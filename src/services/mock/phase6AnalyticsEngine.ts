import type {
  BusinessInsightItem,
  CustomerAnalyticsReport,
  CustomReportCatalog,
  CustomReportDatasetSpec,
  CustomReportRunRequest,
  CustomReportRunResponse,
  DemandInventoryForecastReport,
  DemandReorderRow,
  ExecutiveAnalyticsOverview,
  FinancialAnalyticsReport,
  InventoryAnalyticsReport,
  OperationsAnalyticsBundle,
  ProfitabilityReport,
  PurchaseAnalyticsReport,
  SalesAnalyticsReport,
  SupplierPerformanceReport,
  WarehousePerformanceReport,
} from '@/features/analytics/types/analytics';
import { addMinor, minorToDecimalString, subMinor, toMinorUnits } from '@/utils/money';
import type { MockDatabaseState } from './mockDb';
import {
  buildFinanceDashboardMetrics,
  buildFinancialStatements,
  getInventoryWacMinor,
  syncPartySubledgerBalances,
} from './phase4PostingEngine';

function pct(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function diffDaysInclusive(laterIso: string, earlierIso: string): number {
  const a = Date.parse(`${laterIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${earlierIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  return Math.max(1, Math.floor((a - b) / 86400000) + 1);
}

function shiftDate(isoDate: string, deltaDays: number): string {
  const base = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(base)) return isoDate;
  return new Date(base + deltaDays * 86400000).toISOString().slice(0, 10);
}

function getTenantMeta(db: MockDatabaseState, tenantId: string) {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  return {
    currency: tenant?.preferences.currency ?? 'INR',
    timezone: tenant?.preferences.timezone ?? 'Asia/Kolkata',
  };
}

export function buildExecutiveAnalyticsOverview(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): ExecutiveAnalyticsOverview {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  syncPartySubledgerBalances(db, tenantId);

  const stmts = buildFinancialStatements(db, tenantId, dateFrom, dateTo);
  const finDash = buildFinanceDashboardMetrics(db, tenantId);

  const revMinor = stmts.profitAndLoss.totalRevenueMinor;
  const grossMinor = stmts.profitAndLoss.grossProfitMinor;
  const netMinor = stmts.profitAndLoss.netProfitMinor;

  const bookedSos = db.salesOrders.filter(
    (o) =>
      o.tenantId === tenantId &&
      o.status !== 'cancelled' &&
      !o.isReplacementOrder &&
      o.orderDate >= dateFrom &&
      o.orderDate <= dateTo,
  );
  const bookedPos = db.purchaseOrders.filter(
    (po) =>
      po.tenantId === tenantId &&
      po.status !== 'cancelled' &&
      po.orderDate >= dateFrom &&
      po.orderDate <= dateTo,
  );

  const bookedSalesMinor = bookedSos.reduce((s, o) => addMinor(s, toMinorUnits(o.grandTotal)), 0);
  const bookedPurchasesMinor = bookedPos.reduce((s, p) => addMinor(s, toMinorUnits(p.grandTotal)), 0);

  const deliveries = db.deliveryTasks.filter(
    (d) =>
      d.tenantId === tenantId &&
      d.status !== 'cancelled' &&
      d.scheduledDate >= dateFrom &&
      d.scheduledDate <= dateTo,
  );
  const completedDeliveries = deliveries.filter((d) => d.status === 'delivered');

  const execs = db.automationExecutions.filter(
    (e) =>
      e.tenantId === tenantId &&
      e.status !== 'cancelled' &&
      e.createdAt.slice(0, 10) >= dateFrom &&
      e.createdAt.slice(0, 10) <= dateTo,
  );
  const succeededExecs = execs.filter((e) => e.status === 'succeeded');

  const insights = evaluateDeterministicInsights(db, tenantId, dateFrom, dateTo);

  return {
    dateFrom,
    dateTo,
    currency,
    timezone,
    methodology: {
      formulaNote:
        'Revenue, Gross Profit, Net Profit, Cash, AR, AP, and Inventory Asset derive directly from posted Phase 4 General Ledger entries. Sales & Purchase bookings exclude cancelled orders and replacement orders.',
      dateBasis: `Document / GL entry date between ${dateFrom} and ${dateTo}`,
      includedStatuses: ['posted journals', 'non-cancelled orders', 'non-cancelled deliveries'],
      excludedStatuses: ['draft journals', 'cancelled orders/invoices/deliveries', 'replacement_order'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
      limitationNote:
        'Dates compare stored ISO strings normalized for the tenant fiscal calendar rather than dynamic DST conversion.',
    },
    kpis: {
      glRecognizedRevenue: stmts.profitAndLoss.totalRevenue,
      glGrossProfit: stmts.profitAndLoss.grossProfit,
      glNetProfit: stmts.profitAndLoss.netProfit,
      glGrossMarginPercent: pct(grossMinor, revMinor),
      glNetMarginPercent: pct(netMinor, revMinor),
      cashAndBankBalance: finDash.cashAndBankBalance,
      accountsReceivableControl: finDash.accountsReceivable,
      accountsPayableControl: finDash.accountsPayable,
      inventoryValuationWac: finDash.inventoryValuation,
      bookedSalesOrderValue: minorToDecimalString(bookedSalesMinor),
      bookedPurchaseOrderValue: minorToDecimalString(bookedPurchasesMinor),
      deliveryOnTimeCompletionPercent: pct(completedDeliveries.length, deliveries.length),
      totalDeliveriesEvaluated: deliveries.length,
      automationSuccessRatePercent: pct(succeededExecs.length, execs.length),
    },
    topInsights: insights.slice(0, 4),
  };
}

export function buildSalesAnalyticsReport(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): SalesAnalyticsReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  const stmts = buildFinancialStatements(db, tenantId, dateFrom, dateTo);
  syncPartySubledgerBalances(db, tenantId);

  const orders = db.salesOrders.filter(
    (o) =>
      o.tenantId === tenantId &&
      o.status !== 'cancelled' &&
      !o.isReplacementOrder &&
      o.orderDate >= dateFrom &&
      o.orderDate <= dateTo,
  );
  const invoices = db.salesInvoices.filter(
    (i) =>
      i.tenantId === tenantId &&
      !['draft', 'cancelled'].includes(i.status) &&
      i.invoiceDate >= dateFrom &&
      i.invoiceDate <= dateTo,
  );
  const creditNotes = db.creditNotes.filter(
    (c) =>
      c.tenantId === tenantId &&
      c.status !== 'draft' &&
      c.issueDate >= dateFrom &&
      c.issueDate <= dateTo,
  );
  const quotations = db.salesQuotations.filter(
    (q) => q.tenantId === tenantId && q.quotationDate >= dateFrom && q.quotationDate <= dateTo,
  );

  const bookedMinor = orders.reduce((acc, o) => addMinor(acc, toMinorUnits(o.grandTotal)), 0);
  const cnMinor = creditNotes.reduce((acc, c) => addMinor(acc, toMinorUnits(c.grandTotal)), 0);

  const dailyMap = new Map<string, { bookedMinor: number; invoicedMinor: number }>();
  for (const o of orders) {
    const cur = dailyMap.get(o.orderDate) ?? { bookedMinor: 0, invoicedMinor: 0 };
    cur.bookedMinor = addMinor(cur.bookedMinor, toMinorUnits(o.grandTotal));
    dailyMap.set(o.orderDate, cur);
  }
  for (const inv of invoices) {
    const cur = dailyMap.get(inv.invoiceDate) ?? { bookedMinor: 0, invoicedMinor: 0 };
    cur.invoicedMinor = addMinor(cur.invoicedMinor, toMinorUnits(inv.grandTotal));
    dailyMap.set(inv.invoiceDate, cur);
  }

  const catMap = new Map<string, { quantity: number; netMinor: number }>();
  const prodMap = new Map<string, { productId: string; sku: string; productName: string; qty: number; netMinor: number }>();
  for (const inv of invoices) {
    for (const item of inv.items) {
      const prod = db.products.find((p) => p.id === item.productId && p.tenantId === tenantId);
      const cat = prod?.categoryName ?? 'Uncategorized';
      const curCat = catMap.get(cat) ?? { quantity: 0, netMinor: 0 };
      curCat.quantity += item.quantity;
      curCat.netMinor = addMinor(curCat.netMinor, toMinorUnits(item.taxableValue));
      catMap.set(cat, curCat);

      const curProd = prodMap.get(item.productId) ?? {
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        qty: 0,
        netMinor: 0,
      };
      curProd.qty += item.quantity;
      curProd.netMinor = addMinor(curProd.netMinor, toMinorUnits(item.taxableValue));
      prodMap.set(item.productId, curProd);
    }
  }

  const custMap = new Map<
    string,
    { customerId: string; customerName: string; orderCount: number; bookedMinor: number; invoicedMinor: number }
  >();
  for (const o of orders) {
    const cur = custMap.get(o.customerId) ?? {
      customerId: o.customerId,
      customerName: o.customerName,
      orderCount: 0,
      bookedMinor: 0,
      invoicedMinor: 0,
    };
    cur.orderCount += 1;
    cur.bookedMinor = addMinor(cur.bookedMinor, toMinorUnits(o.grandTotal));
    custMap.set(o.customerId, cur);
  }
  for (const inv of invoices) {
    const cur = custMap.get(inv.customerId) ?? {
      customerId: inv.customerId,
      customerName: inv.customerName,
      orderCount: 0,
      bookedMinor: 0,
      invoicedMinor: 0,
    };
    cur.invoicedMinor = addMinor(cur.invoicedMinor, toMinorUnits(inv.grandTotal));
    custMap.set(inv.customerId, cur);
  }

  const aovMinor = orders.length > 0 ? Math.round(bookedMinor / orders.length) : 0;

  return {
    methodology: {
      formulaNote:
        'Booked value sums non-cancelled Sales Orders (grandTotal); Invoiced Revenue uses Phase 4 posted GL revenue (4010/4020 minus 4100 returns); SKU/category breakdown sums issued invoice line taxableValue.',
      dateBasis: `orderDate / invoiceDate in [${dateFrom}, ${dateTo}]`,
      includedStatuses: ['sales_order != cancelled', 'sales_invoice issued/partially_paid/paid/overdue/credited'],
      excludedStatuses: ['draft invoices', 'cancelled documents', 'replacement_order'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
    },
    dateFrom,
    dateTo,
    bookedOrderCount: orders.length,
    bookedOrderValue: minorToDecimalString(bookedMinor),
    invoicedRevenueGl: stmts.profitAndLoss.totalRevenue,
    creditNoteAdjustments: minorToDecimalString(cnMinor),
    averageOrderValue: minorToDecimalString(aovMinor),
    quotationConversionRatePercent: pct(
      quotations.filter((q) => q.status === 'converted').length,
      quotations.length,
    ),
    dailySeries: Array.from(dailyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({
        date,
        bookedValue: Number(minorToDecimalString(v.bookedMinor)),
        invoicedValue: Number(minorToDecimalString(v.invoicedMinor)),
      })),
    byCategory: Array.from(catMap.entries()).map(([categoryName, v]) => ({
      categoryName,
      quantity: v.quantity,
      invoicedNetValue: minorToDecimalString(v.netMinor),
    })),
    byCustomer: Array.from(custMap.values())
      .sort((a, b) => b.bookedMinor - a.bookedMinor)
      .map((c) => {
        const cust = db.customers.find((x) => x.id === c.customerId && x.tenantId === tenantId);
        return {
          customerId: c.customerId,
          customerName: c.customerName,
          orderCount: c.orderCount,
          bookedValue: minorToDecimalString(c.bookedMinor),
          invoicedValue: minorToDecimalString(c.invoicedMinor),
          outstandingBalance: minorToDecimalString(toMinorUnits(cust?.financial.outstandingBalance ?? 0)),
        };
      }),
    topProducts: Array.from(prodMap.values())
      .sort((a, b) => b.netMinor - a.netMinor)
      .slice(0, 10)
      .map((p) => ({
        productId: p.productId,
        sku: p.sku,
        productName: p.productName,
        quantitySold: p.qty,
        invoicedNetValue: minorToDecimalString(p.netMinor),
      })),
  };
}

export function buildPurchaseAnalyticsReport(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): PurchaseAnalyticsReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  const pos = db.purchaseOrders.filter(
    (p) =>
      p.tenantId === tenantId &&
      p.status !== 'cancelled' &&
      p.orderDate >= dateFrom &&
      p.orderDate <= dateTo,
  );
  const bills = db.purchaseBills.filter(
    (b) =>
      b.tenantId === tenantId &&
      !['draft', 'cancelled'].includes(b.status) &&
      b.supplierInvoiceDate >= dateFrom &&
      b.supplierInvoiceDate <= dateTo,
  );
  const dns = db.debitNotes.filter(
    (d) =>
      d.tenantId === tenantId &&
      d.status !== 'draft' &&
      d.issueDate >= dateFrom &&
      d.issueDate <= dateTo,
  );
  const grns = db.grns.filter(
    (g) => g.tenantId === tenantId && g.receivedDate >= dateFrom && g.receivedDate <= dateTo,
  );

  const poMinor = pos.reduce((s, p) => addMinor(s, toMinorUnits(p.grandTotal)), 0);
  const billMinor = bills.reduce((s, b) => addMinor(s, toMinorUnits(b.grandTotal)), 0);
  const dnMinor = dns.reduce((s, d) => addMinor(s, toMinorUnits(d.grandTotal)), 0);

  let accQty = 0;
  let rejQty = 0;
  const supMap = new Map<
    string,
    {
      supplierId: string;
      supplierName: string;
      poCount: number;
      poMinor: number;
      billMinor: number;
      accQty: number;
      rejQty: number;
    }
  >();

  for (const po of pos) {
    const cur = supMap.get(po.supplierId) ?? {
      supplierId: po.supplierId,
      supplierName: po.supplierName,
      poCount: 0,
      poMinor: 0,
      billMinor: 0,
      accQty: 0,
      rejQty: 0,
    };
    cur.poCount += 1;
    cur.poMinor = addMinor(cur.poMinor, toMinorUnits(po.grandTotal));
    supMap.set(po.supplierId, cur);
  }
  for (const b of bills) {
    const cur = supMap.get(b.supplierId) ?? {
      supplierId: b.supplierId,
      supplierName: b.supplierName,
      poCount: 0,
      poMinor: 0,
      billMinor: 0,
      accQty: 0,
      rejQty: 0,
    };
    cur.billMinor = addMinor(cur.billMinor, toMinorUnits(b.grandTotal));
    supMap.set(b.supplierId, cur);
  }
  for (const g of grns) {
    accQty += g.totalAcceptedQuantity;
    rejQty += g.totalRejectedQuantity;
    const cur = supMap.get(g.supplierId);
    if (cur) {
      cur.accQty += g.totalAcceptedQuantity;
      cur.rejQty += g.totalRejectedQuantity;
    }
  }

  return {
    methodology: {
      formulaNote:
        'Committed spend sums non-cancelled Purchase Orders; Billed spend sums recorded/paid Purchase Bills; GRN quality sums accepted vs rejected quantities.',
      dateBasis: `orderDate / supplierInvoiceDate / receivedDate in [${dateFrom}, ${dateTo}]`,
      includedStatuses: ['PO != cancelled', 'Bills recorded/partially_paid/paid', 'Posted GRNs'],
      excludedStatuses: ['cancelled POs/bills', 'draft bills'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
    },
    dateFrom,
    dateTo,
    poCount: pos.length,
    committedPoSpend: minorToDecimalString(poMinor),
    billedSpend: minorToDecimalString(billMinor),
    debitNoteAdjustments: minorToDecimalString(dnMinor),
    grnAcceptedUnits: accQty,
    grnRejectedUnits: rejQty,
    overallRejectionRatePercent: pct(rejQty, accQty + rejQty),
    bySupplier: Array.from(supMap.values())
      .sort((a, b) => b.poMinor - a.poMinor)
      .map((s) => ({
        supplierId: s.supplierId,
        supplierName: s.supplierName,
        poCount: s.poCount,
        committedSpend: minorToDecimalString(s.poMinor),
        billedSpend: minorToDecimalString(s.billMinor),
        acceptedQty: s.accQty,
        rejectedQty: s.rejQty,
      })),
  };
}

export function buildInventoryAnalyticsReport(
  db: MockDatabaseState,
  tenantId: string,
): InventoryAnalyticsReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  const stocks = db.inventoryStocks.filter((s) => s.tenantId === tenantId);
  const batches = db.inventoryBatches.filter((b) => b.tenantId === tenantId);

  let sellable = 0;
  let reserved = 0;
  let damaged = 0;
  let totalValMinor = 0;

  const whMap = new Map<
    string,
    { warehouseId: string; warehouseName: string; avail: number; res: number; dmg: number; valMinor: number }
  >();
  const catMap = new Map<string, { sellable: number; valMinor: number }>();
  const availByProd = new Map<string, number>();

  for (const st of stocks) {
    const prod = db.products.find((p) => p.id === st.productId && p.tenantId === tenantId);
    const wh = db.warehouses.find((w) => w.id === st.warehouseId && w.tenantId === tenantId);
    if (!prod || !wh) continue;

    const sellableQty = st.availableQuantity + st.reservedQuantity;
    const wacMinor = getInventoryWacMinor(db, tenantId, prod.id, st.variantId);
    const valMinor = Math.round(sellableQty * wacMinor);

    sellable += sellableQty;
    reserved += st.reservedQuantity;
    damaged += st.damagedQuantity;
    totalValMinor = addMinor(totalValMinor, valMinor);

    availByProd.set(prod.id, (availByProd.get(prod.id) ?? 0) + st.availableQuantity);

    const wCur = whMap.get(wh.id) ?? {
      warehouseId: wh.id,
      warehouseName: wh.name,
      avail: 0,
      res: 0,
      dmg: 0,
      valMinor: 0,
    };
    wCur.avail += st.availableQuantity;
    wCur.res += st.reservedQuantity;
    wCur.dmg += st.damagedQuantity;
    wCur.valMinor = addMinor(wCur.valMinor, valMinor);
    whMap.set(wh.id, wCur);

    const cCur = catMap.get(prod.categoryName) ?? { sellable: 0, valMinor: 0 };
    cCur.sellable += sellableQty;
    cCur.valMinor = addMinor(cCur.valMinor, valMinor);
    catMap.set(prod.categoryName, cCur);
  }

  let lowCount = 0;
  let oosCount = 0;
  const activeProds = db.products.filter((p) => p.tenantId === tenantId && p.trackInventory && p.status === 'active');
  for (const p of activeProds) {
    const avail = availByProd.get(p.id) ?? 0;
    if (avail <= 0) oosCount += 1;
    else if (p.reorderLevel > 0 && avail <= p.reorderLevel) lowCount += 1;
  }

  return {
    methodology: {
      formulaNote:
        'Inventory valuation uses Phase 4 Weighted Average Cost (wacByInventoryKey) × physical sellable units (availableQuantity + reservedQuantity), excluding damaged stock to tie to GL Inventory Asset 1300.',
      dateBasis: 'Current real-time inventory state snapshot',
      includedStatuses: ['active tracked products', 'all non-depleted batches'],
      excludedStatuses: ['inactive/non-tracked service SKUs'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
      limitationNote: 'Historical snapshot time-travel of daily inventory balance is not persisted in Phase 2/4.',
    },
    trackedSkuCount: activeProds.length,
    sellableUnits: sellable,
    reservedUnits: reserved,
    damagedUnits: damaged,
    totalWacValuation: minorToDecimalString(totalValMinor),
    lowStockSkuCount: lowCount,
    outOfStockSkuCount: oosCount,
    expiringSoonBatchCount: batches.filter((b) => b.status === 'expiring_soon').length,
    expiredBatchCount: batches.filter((b) => b.status === 'expired').length,
    byWarehouse: Array.from(whMap.values()).map((w) => ({
      warehouseId: w.warehouseId,
      warehouseName: w.warehouseName,
      availableUnits: w.avail,
      reservedUnits: w.res,
      damagedUnits: w.dmg,
      wacValuation: minorToDecimalString(w.valMinor),
    })),
    byCategory: Array.from(catMap.entries()).map(([categoryName, c]) => ({
      categoryName,
      sellableUnits: c.sellable,
      wacValuation: minorToDecimalString(c.valMinor),
    })),
  };
}

export function buildWarehousePerformanceReport(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): WarehousePerformanceReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  const warehouses = db.warehouses.filter((w) => w.tenantId === tenantId);

  const rows = warehouses.map((wh) => {
    const picks = db.pickingLists.filter(
      (p) =>
        p.tenantId === tenantId &&
        p.warehouseId === wh.id &&
        p.createdAt.slice(0, 10) >= dateFrom &&
        p.createdAt.slice(0, 10) <= dateTo,
    );
    const completedPicks = picks.filter((p) => p.status === 'completed' && p.completedAt);
    let pickHoursSum = 0;
    for (const p of completedPicks) {
      const start = Date.parse(p.createdAt);
      const end = Date.parse(p.completedAt!);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        pickHoursSum += (end - start) / 3600000;
      }
    }

    const dispatches = db.dispatches.filter(
      (d) =>
        d.tenantId === tenantId &&
        d.warehouseId === wh.id &&
        d.dispatchDate >= dateFrom &&
        d.dispatchDate <= dateTo &&
        d.status !== 'cancelled',
    );
    const tasks = db.deliveryTasks.filter(
      (t) =>
        t.tenantId === tenantId &&
        t.warehouseId === wh.id &&
        t.scheduledDate >= dateFrom &&
        t.scheduledDate <= dateTo &&
        t.status !== 'cancelled',
    );
    const completedTasks = tasks.filter((t) => t.status === 'delivered');
    const failedTasks = tasks.filter((t) => t.status === 'failed');

    return {
      warehouseId: wh.id,
      warehouseName: wh.name,
      pickingListsTotal: picks.length,
      pickingCompletedCount: completedPicks.length,
      avgPickingHours:
        completedPicks.length > 0 ? Math.round((pickHoursSum / completedPicks.length) * 10) / 10 : 0,
      dispatchesTotal: dispatches.length,
      deliveriesTotal: tasks.length,
      deliveriesCompleted: completedTasks.length,
      deliveriesFailed: failedTasks.length,
      deliveryCompletionRatePercent: pct(completedTasks.length, tasks.length),
    };
  });

  return {
    methodology: {
      formulaNote:
        'Average Picking Hours computes mean (completedAt - createdAt) over completed PickingLists; Delivery Completion Rate computes delivered / non-cancelled DeliveryTasks per origin warehouse.',
      dateBasis: `Pick createdAt / dispatchDate / scheduledDate in [${dateFrom}, ${dateTo}]`,
      includedStatuses: ['all non-cancelled picking lists, dispatches, delivery tasks'],
      excludedStatuses: ['cancelled dispatches and cancelled delivery tasks'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
    },
    warehouses: rows,
  };
}

export function buildCustomerAnalyticsReport(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): CustomerAnalyticsReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  syncPartySubledgerBalances(db, tenantId);

  const custs = db.customers.filter((c) => c.tenantId === tenantId);
  const rows = custs.map((c) => {
    const orders = db.salesOrders.filter(
      (o) =>
        o.tenantId === tenantId &&
        o.customerId === c.id &&
        o.status !== 'cancelled' &&
        !o.isReplacementOrder &&
        o.orderDate >= dateFrom &&
        o.orderDate <= dateTo,
    );
    const invMinor = db.salesInvoices
      .filter(
        (i) =>
          i.tenantId === tenantId &&
          i.customerId === c.id &&
          !['draft', 'cancelled'].includes(i.status) &&
          i.invoiceDate >= dateFrom &&
          i.invoiceDate <= dateTo,
      )
      .reduce((acc, i) => addMinor(acc, toMinorUnits(i.grandTotal)), 0);
    const payMinor = db.payments
      .filter(
        (p) =>
          p.tenantId === tenantId &&
          p.direction === 'inbound_customer' &&
          p.partyId === c.id &&
          p.paymentDate >= dateFrom &&
          p.paymentDate <= dateTo,
      )
      .reduce((acc, p) => addMinor(acc, toMinorUnits(p.amount)), 0);
    const cnMinor = db.creditNotes
      .filter(
        (cn) =>
          cn.tenantId === tenantId &&
          cn.customerId === c.id &&
          cn.status !== 'draft' &&
          cn.issueDate >= dateFrom &&
          cn.issueDate <= dateTo,
      )
      .reduce((acc, cn) => addMinor(acc, toMinorUnits(cn.grandTotal)), 0);

    const outMinor = toMinorUnits(c.financial.outstandingBalance);
    const limitMinor = toMinorUnits(c.financial.creditLimit);
    const orderDates = orders.map((o) => o.orderDate).sort();

    return {
      customerId: c.id,
      customerCode: c.code,
      customerName: c.name,
      customerGroup: c.groupName ?? 'Standard',
      ordersCount: orders.length,
      invoicedTotal: minorToDecimalString(invMinor),
      collectedTotal: minorToDecimalString(payMinor),
      creditNoteTotal: minorToDecimalString(cnMinor),
      outstandingBalance: minorToDecimalString(outMinor),
      creditLimit: minorToDecimalString(limitMinor),
      creditUtilizationPercent: pct(outMinor, limitMinor),
      lastOrderDate: orderDates[orderDates.length - 1] ?? c.createdAt.slice(0, 10),
    };
  });

  const totalArMinor = custs.reduce((s, c) => addMinor(s, toMinorUnits(c.financial.outstandingBalance)), 0);

  return {
    methodology: {
      formulaNote:
        'Outstanding balances sync directly from Phase 4 AR subledgers (opening + issued invoices - collections - credit notes); period invoiced/collected sums only non-cancelled posted transactions inside the date range.',
      dateBasis: `Transaction date in [${dateFrom}, ${dateTo}]; current credit utilization uses live AR balance / creditLimit`,
      includedStatuses: ['active/inactive customers', 'issued invoices', 'recorded payments'],
      excludedStatuses: ['cancelled/draft invoices'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
      limitationNote: 'True SaaS multi-year cohort LTV/churn modeling is deferred due to short single-month history.',
    },
    totalCustomers: custs.length,
    activeCustomers: custs.filter((c) => c.status === 'active').length,
    customersWithOrdersInPeriod: rows.filter((r) => r.ordersCount > 0).length,
    totalArBalance: minorToDecimalString(totalArMinor),
    customersNearCreditLimitCount: rows.filter((r) => r.creditUtilizationPercent >= 80).length,
    customers: rows,
  };
}

export function buildSupplierPerformanceReport(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): SupplierPerformanceReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  syncPartySubledgerBalances(db, tenantId);

  const suppliers = db.suppliers.filter((s) => s.tenantId === tenantId);
  const rows = suppliers.map((sup) => {
    const pos = db.purchaseOrders.filter(
      (p) =>
        p.tenantId === tenantId &&
        p.supplierId === sup.id &&
        p.status !== 'cancelled' &&
        p.orderDate >= dateFrom &&
        p.orderDate <= dateTo,
    );
    const grns = db.grns.filter(
      (g) =>
        g.tenantId === tenantId &&
        g.supplierId === sup.id &&
        g.receivedDate >= dateFrom &&
        g.receivedDate <= dateTo,
    );
    const bills = db.purchaseBills.filter(
      (b) =>
        b.tenantId === tenantId &&
        b.supplierId === sup.id &&
        !['draft', 'cancelled'].includes(b.status) &&
        b.supplierInvoiceDate >= dateFrom &&
        b.supplierInvoiceDate <= dateTo,
    );

    let onTimeCount = 0;
    let accQty = 0;
    let rejQty = 0;
    for (const g of grns) {
      accQty += g.totalAcceptedQuantity;
      rejQty += g.totalRejectedQuantity;
      const linkedPo = db.purchaseOrders.find((p) => p.id === g.purchaseOrderId && p.tenantId === tenantId);
      if (linkedPo && g.receivedDate <= linkedPo.expectedDeliveryDate) {
        onTimeCount += 1;
      }
    }

    const orderedQty = pos.reduce((s, p) => s + p.totalOrderedQuantity, 0);
    const receivedQty = pos.reduce((s, p) => s + p.totalReceivedQuantity, 0);
    const billMinor = bills.reduce((s, b) => addMinor(s, toMinorUnits(b.grandTotal)), 0);

    return {
      supplierId: sup.id,
      supplierCode: sup.code,
      supplierName: sup.name,
      poCount: pos.length,
      grnCount: grns.length,
      onTimeGrnCount: onTimeCount,
      onTimeRatePercent: pct(onTimeCount, grns.length),
      acceptedQty: accQty,
      rejectedQty: rejQty,
      qualityAcceptRatePercent: pct(accQty, accQty + rejQty),
      fillRatePercent: pct(receivedQty, orderedQty),
      billedSpend: minorToDecimalString(billMinor),
      outstandingPayable: minorToDecimalString(toMinorUnits(sup.financial.outstandingBalance)),
    };
  });

  return {
    methodology: {
      formulaNote:
        'On-Time GRN Rate = GRNs received on/before linked PO expectedDeliveryDate ÷ Total GRNs; Quality Accept Rate = Accepted Qty ÷ (Accepted + Rejected); Fill Rate = PO Received Qty ÷ PO Ordered Qty.',
      dateBasis: `orderDate / receivedDate / supplierInvoiceDate in [${dateFrom}, ${dateTo}]`,
      includedStatuses: ['non-cancelled POs', 'posted GRNs', 'recorded/paid bills'],
      excludedStatuses: ['cancelled POs and draft/cancelled bills'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
    },
    suppliers: rows,
  };
}

export function buildFinancialAndProfitabilityReports(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): { financial: FinancialAnalyticsReport; profitability: ProfitabilityReport } {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  const stmts = buildFinancialStatements(db, tenantId, dateFrom, dateTo);
  const finDash = buildFinanceDashboardMetrics(db, tenantId);

  const revMinor = stmts.profitAndLoss.totalRevenueMinor;
  const grossMinor = stmts.profitAndLoss.grossProfitMinor;
  const netMinor = stmts.profitAndLoss.netProfitMinor;

  const totalAssetsMinor = stmts.balanceSheet.totalAssetsMinor;
  const totalLiabMinor = stmts.balanceSheet.totalLiabilitiesMinor;
  const ratio = totalLiabMinor > 0 ? Math.round((totalAssetsMinor / totalLiabMinor) * 100) / 100 : 0;

  const financial: FinancialAnalyticsReport = {
    methodology: {
      formulaNote:
        '100% derived from Phase 4 GL P&L, Balance Sheet, and Indirect Cash Flow entries. Never reads unposted draft vouchers or mutable catalog figures.',
      dateBasis: `GL journal entryDate in [${dateFrom}, ${dateTo}] (Balance sheet balances as of ${dateTo})`,
      includedStatuses: ['posted journals', 'reversed journals + their balancing reversals'],
      excludedStatuses: ['draft journals'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
    },
    dateFrom,
    dateTo,
    revenueGl: stmts.profitAndLoss.totalRevenue,
    cogsGl: stmts.profitAndLoss.totalCogs,
    grossProfitGl: stmts.profitAndLoss.grossProfit,
    operatingExpensesGl: stmts.profitAndLoss.totalOperatingExpense,
    netProfitGl: stmts.profitAndLoss.netProfit,
    grossMarginPercent: pct(grossMinor, revMinor),
    netMarginPercent: pct(netMinor, revMinor),
    cashBalance: finDash.cashAndBankBalance,
    arBalance: finDash.accountsReceivable,
    apBalance: finDash.accountsPayable,
    inventoryAssetBalance: finDash.inventoryValuation,
    currentRatioEstimate: ratio,
    netCashChangePeriod: stmts.cashFlowStatement.netCashChange,
    expenseBreakdown: stmts.profitAndLoss.operatingExpenseLines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      amount: l.amount,
    })),
  };

  // Product Profitability derived strictly from issued non-cancelled Sales Invoices net of Credit Notes & applicable WAC
  const issuedInvs = db.salesInvoices.filter(
    (i) =>
      i.tenantId === tenantId &&
      !['draft', 'cancelled'].includes(i.status) &&
      i.invoiceDate >= dateFrom &&
      i.invoiceDate <= dateTo,
  );
  const cns = db.creditNotes.filter(
    (c) =>
      c.tenantId === tenantId &&
      c.status !== 'draft' &&
      c.issueDate >= dateFrom &&
      c.issueDate <= dateTo,
  );

  const prodStats = new Map<
    string,
    {
      productId: string;
      sku: string;
      productName: string;
      categoryName: string;
      qty: number;
      netRevMinor: number;
      wacUnitMinor: number;
      totalCostMinor: number;
    }
  >();

  for (const inv of issuedInvs) {
    for (const item of inv.items) {
      const prod = db.products.find((p) => p.id === item.productId && p.tenantId === tenantId);
      const unitWac = getInventoryWacMinor(db, tenantId, item.productId, item.variantId);
      const cur = prodStats.get(item.productId) ?? {
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        categoryName: prod?.categoryName ?? 'General',
        qty: 0,
        netRevMinor: 0,
        wacUnitMinor: unitWac,
        totalCostMinor: 0,
      };
      cur.qty += item.quantity;
      cur.netRevMinor = addMinor(cur.netRevMinor, toMinorUnits(item.taxableValue));
      cur.totalCostMinor = addMinor(cur.totalCostMinor, Math.round(item.quantity * unitWac));
      prodStats.set(item.productId, cur);
    }
  }

  for (const cn of cns) {
    for (const item of cn.items) {
      const cur = prodStats.get(item.productId);
      if (cur) {
        const returnValMinor = Math.round(item.quantity * toMinorUnits(item.unitPrice));
        const unitWac = cur.wacUnitMinor;
        cur.qty = Math.max(0, cur.qty - item.quantity);
        cur.netRevMinor = subMinor(cur.netRevMinor, returnValMinor);
        cur.totalCostMinor = Math.max(0, subMinor(cur.totalCostMinor, Math.round(item.quantity * unitWac)));
      }
    }
  }

  let totalNetMinor = 0;
  let totalCostMinor = 0;
  const prodRows = Array.from(prodStats.values())
    .sort((a, b) => b.netRevMinor - a.netRevMinor)
    .map((p) => {
      totalNetMinor = addMinor(totalNetMinor, p.netRevMinor);
      totalCostMinor = addMinor(totalCostMinor, p.totalCostMinor);
      const marginMinor = subMinor(p.netRevMinor, p.totalCostMinor);
      return {
        productId: p.productId,
        sku: p.sku,
        productName: p.productName,
        categoryName: p.categoryName,
        invoicedQty: p.qty,
        netInvoicedRevenue: minorToDecimalString(p.netRevMinor),
        unitWacCost: minorToDecimalString(p.wacUnitMinor),
        totalWacCost: minorToDecimalString(p.totalCostMinor),
        grossMargin: minorToDecimalString(marginMinor),
        marginPercent: pct(marginMinor, p.netRevMinor),
      };
    });

  const totalMarginMinor = subMinor(totalNetMinor, totalCostMinor);

  const profitability: ProfitabilityReport = {
    methodology: {
      formulaNote:
        'Product Gross Margin = Issued Invoice Line Taxable Value (net of Credit Note item returns) − (Invoiced Quantity × Current Running WAC).',
      dateBasis: `Issued invoiceDate / creditNote issueDate in [${dateFrom}, ${dateTo}]`,
      includedStatuses: ['issued/partially_paid/paid/overdue/credited invoices', 'credit notes'],
      excludedStatuses: ['draft/cancelled invoices', 'taxes (GST excluded from revenue & margin)'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
      limitationNote:
        'Uses current Weighted Average Cost (wacByInventoryKey) rather than frozen historical per-invoice lot cost layers.',
    },
    totalInvoicedNetValue: minorToDecimalString(totalNetMinor),
    totalApplicableWacCost: minorToDecimalString(totalCostMinor),
    totalEstimatedGrossMargin: minorToDecimalString(totalMarginMinor),
    overallMarginPercent: pct(totalMarginMinor, totalNetMinor),
    products: prodRows,
  };

  return { financial, profitability };
}

export function buildOperationsAnalyticsBundle(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): OperationsAnalyticsBundle {
  const { financial, profitability } = buildFinancialAndProfitabilityReports(
    db,
    tenantId,
    dateFrom,
    dateTo,
  );
  return {
    sales: buildSalesAnalyticsReport(db, tenantId, dateFrom, dateTo),
    purchasing: buildPurchaseAnalyticsReport(db, tenantId, dateFrom, dateTo),
    inventory: buildInventoryAnalyticsReport(db, tenantId),
    warehousePerformance: buildWarehousePerformanceReport(db, tenantId, dateFrom, dateTo),
    customers: buildCustomerAnalyticsReport(db, tenantId, dateFrom, dateTo),
    suppliers: buildSupplierPerformanceReport(db, tenantId, dateFrom, dateTo),
    financial,
    profitability,
  };
}

export function buildDemandInventoryForecast(
  db: MockDatabaseState,
  tenantId: string,
  params: { asOfDate?: string; lookbackDays?: number; targetCoverDays?: number } = {},
): DemandInventoryForecastReport {
  const { currency, timezone } = getTenantMeta(db, tenantId);
  const asOfDate = params.asOfDate || '2026-12-22';
  const lookbackDays = Math.max(7, Math.min(90, Number(params.lookbackDays ?? 22)));
  const targetCoverDays = Math.max(7, Math.min(90, Number(params.targetCoverDays ?? 21)));
  const lookbackStart = shiftDate(asOfDate, -(lookbackDays - 1));

  // Observed outward demand across non-cancelled active Sales Orders in lookback window
  const relevantOrders = db.salesOrders.filter(
    (o) =>
      o.tenantId === tenantId &&
      !['draft', 'cancelled'].includes(o.status) &&
      !o.isReplacementOrder &&
      o.orderDate >= lookbackStart &&
      o.orderDate <= asOfDate,
  );
  const distinctDates = new Set(relevantOrders.map((o) => o.orderDate));
  const activeHistoryDays = distinctDates.size;

  const outwardByProdWh = new Map<string, number>();
  for (const so of relevantOrders) {
    for (const item of so.items) {
      const k = `${item.productId}::${so.warehouseId}`;
      outwardByProdWh.set(k, (outwardByProdWh.get(k) ?? 0) + item.quantity);
    }
  }

  // Incoming open PO stock per product+warehouse
  const incomingByProdWh = new Map<string, number>();
  for (const po of db.purchaseOrders) {
    if (
      po.tenantId !== tenantId ||
      !['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(po.status)
    ) {
      continue;
    }
    for (const item of po.items) {
      const pending = Math.max(0, item.orderedQuantity - item.receivedQuantity);
      if (pending <= 0) continue;
      const k = `${item.productId}::${po.destinationWarehouseId}`;
      incomingByProdWh.set(k, (incomingByProdWh.get(k) ?? 0) + pending);
    }
  }

  // Group available & reserved per product+warehouse
  const stockAgg = new Map<string, { productId: string; warehouseId: string; avail: number; res: number }>();
  for (const stk of db.inventoryStocks) {
    if (stk.tenantId !== tenantId) continue;
    const k = `${stk.productId}::${stk.warehouseId}`;
    const cur = stockAgg.get(k) ?? {
      productId: stk.productId,
      warehouseId: stk.warehouseId,
      avail: 0,
      res: 0,
    };
    cur.avail += stk.availableQuantity;
    cur.res += stk.reservedQuantity;
    stockAgg.set(k, cur);
  }

  const effectiveDaysSpan = Math.max(1, diffDaysInclusive(asOfDate, lookbackStart));
  const rows: DemandReorderRow[] = [];

  for (const [k, s] of stockAgg.entries()) {
    const prod = db.products.find((p) => p.id === s.productId && p.tenantId === tenantId);
    const wh = db.warehouses.find((w) => w.id === s.warehouseId && w.tenantId === tenantId);
    if (!prod || !wh || !prod.trackInventory) continue;

    const observed = outwardByProdWh.get(k) ?? 0;
    const avgDaily = Math.round((observed / effectiveDaysSpan) * 100) / 100;
    const incoming = incomingByProdWh.get(k) ?? 0;
    const daysOfCover = avgDaily > 0 ? Math.round((s.avail / avgDaily) * 10) / 10 : null;

    let recommended = 0;
    if (avgDaily > 0) {
      const requiredForTarget = targetCoverDays * avgDaily + prod.minStockLevel;
      recommended = Math.max(0, Math.ceil(requiredForTarget - s.avail - incoming));
    } else if (prod.reorderLevel > 0 && s.avail <= prod.reorderLevel) {
      recommended = Math.max(0, Math.ceil(prod.reorderLevel * 2 - s.avail - incoming));
    }

    let urgency: DemandReorderRow['urgency'] = 'adequate';
    if (s.avail <= 0 || (daysOfCover !== null && daysOfCover <= 5)) {
      urgency = 'critical';
    } else if (
      recommended > 0 ||
      (prod.reorderLevel > 0 && s.avail <= prod.reorderLevel) ||
      (daysOfCover !== null && daysOfCover <= 14)
    ) {
      urgency = 'reorder_now';
    } else if (observed === 0) {
      urgency = 'no_movement';
    }

    const confidenceLevel: DemandReorderRow['confidenceLevel'] =
      observed === 0
        ? 'insufficient_history'
        : activeHistoryDays >= 10 && lookbackDays >= 30
          ? 'moderate'
          : 'low_limited_history';

    rows.push({
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      warehouseId: wh.id,
      warehouseName: wh.name,
      unitName: prod.primaryUnitName,
      observedOutwardUnits: observed,
      activeHistoryDays,
      avgDailyDemand: avgDaily,
      availableStock: s.avail,
      reservedStock: s.res,
      incomingOnOrderQty: incoming,
      reorderLevel: prod.reorderLevel,
      minStockLevel: prod.minStockLevel,
      daysOfCover,
      recommendedOrderQty: recommended,
      urgency,
      confidenceLevel,
      preferredSupplierId: prod.preferredSupplierId ?? null,
      preferredSupplierName: prod.preferredSupplierName,
    });
  }

  rows.sort((a, b) => {
    const rank = { critical: 0, reorder_now: 1, adequate: 2, no_movement: 3 };
    return rank[a.urgency] - rank[b.urgency] || b.recommendedOrderQty - a.recommendedOrderQty;
  });

  return {
    methodology: {
      formulaNote:
        'Deterministic Run-Rate Estimate: avgDailyDemand = observedOutwardUnits / lookbackDays; daysOfCover = availableStock / avgDailyDemand; recommendedOrderQty = max(0, ceil(targetCoverDays * avgDailyDemand + minStockLevel - availableStock - incomingOnOrderQty)).',
      dateBasis: `Confirmed/fulfilled non-cancelled Sales Orders in [${lookbackStart}, ${asOfDate}]`,
      includedStatuses: ['confirmed', 'picking', 'packing', 'dispatched', 'delivered'],
      excludedStatuses: ['draft orders', 'cancelled orders', 'replacement orders'],
      currency,
      timezone,
      calculatedBy: 'mock_analytics_engine_client_side',
      limitationNote:
        'Simple moving run-rate only (NOT ML/ARIMA statistical forecasting). Limited multi-month history causes low confidence ratings where <30 active sales days exist.',
    },
    lookbackStart,
    asOfDate,
    lookbackDays,
    targetCoverDays,
    rows,
  };
}

export function evaluateDeterministicInsights(
  db: MockDatabaseState,
  tenantId: string,
  dateFrom = '2026-12-01',
  dateTo = '2026-12-31',
): BusinessInsightItem[] {
  const { currency } = getTenantMeta(db, tenantId);
  const nowIso = new Date().toISOString();
  const insights: BusinessInsightItem[] = [];

  const invReport = buildInventoryAnalyticsReport(db, tenantId);
  if (invReport.lowStockSkuCount > 0 || invReport.outOfStockSkuCount > 0) {
    insights.push({
      id: `ins-${tenantId}-stock`,
      tenantId,
      category: 'inventory',
      severity: invReport.outOfStockSkuCount > 0 ? 'high' : 'medium',
      title: `${invReport.outOfStockSkuCount} Out-of-Stock & ${invReport.lowStockSkuCount} Low-Stock SKUs`,
      summary: 'Active tracked items are at or below configured warehouse reorder thresholds.',
      recommendation: 'Review Reorder Recommendations and raise draft Purchase Requisitions.',
      ruleBasis: 'Inventory available <= product.reorderLevel across active tracked SKUs.',
      supportingMetrics: [
        { label: 'Low Stock SKUs', value: String(invReport.lowStockSkuCount) },
        { label: 'Out of Stock', value: String(invReport.outOfStockSkuCount) },
        { label: 'WAC Valuation', value: `${currency} ${invReport.totalWacValuation}` },
      ],
      drilldownPath: '/app/analytics/forecasting',
      isMockRuleInsight: true,
      generatedAt: nowIso,
    });
  }

  const custReport = buildCustomerAnalyticsReport(db, tenantId, dateFrom, dateTo);
  if (custReport.customersNearCreditLimitCount > 0) {
    insights.push({
      id: `ins-${tenantId}-credit`,
      tenantId,
      category: 'receivables',
      severity: 'high',
      title: `${custReport.customersNearCreditLimitCount} Customer(s) Above 80% Credit Limit`,
      summary: `Total AR exposure is ${currency} ${custReport.totalArBalance} with partners approaching configured limits.`,
      recommendation: 'Prioritize invoice collections before confirming new credit orders.',
      ruleBasis: 'Customer AR balance / creditLimit >= 80%.',
      supportingMetrics: [
        { label: 'Total AR', value: `${currency} ${custReport.totalArBalance}` },
        { label: 'High Utilization Partners', value: String(custReport.customersNearCreditLimitCount) },
      ],
      drilldownPath: '/app/finance/subledgers',
      isMockRuleInsight: true,
      generatedAt: nowIso,
    });
  }

  const delayedPos = db.purchaseOrders.filter(
    (p) =>
      p.tenantId === tenantId &&
      ['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(p.status) &&
      p.expectedDeliveryDate < dateTo,
  );
  if (delayedPos.length > 0) {
    insights.push({
      id: `ins-${tenantId}-po-delay`,
      tenantId,
      category: 'supplier',
      severity: 'medium',
      title: `${delayedPos.length} Open Purchase Order(s) Past Expected Date`,
      summary: 'Pending inbound supplier shipments may delay downstream customer fulfilment.',
      recommendation: 'Follow up with suppliers in Purchasing or trigger Supplier Delayed alerts.',
      ruleBasis: `Open non-received POs with expectedDeliveryDate < ${dateTo}.`,
      supportingMetrics: [{ label: 'Overdue POs', value: delayedPos.map((p) => p.poNumber).join(', ') }],
      drilldownPath: '/app/purchasing/orders',
      isMockRuleInsight: true,
      generatedAt: nowIso,
    });
  }

  const failedAuto = db.automationExecutions.filter(
    (e) => e.tenantId === tenantId && ['retrying', 'failed'].includes(e.status),
  );
  if (failedAuto.length > 0) {
    insights.push({
      id: `ins-${tenantId}-auto`,
      tenantId,
      category: 'automation',
      severity: 'high',
      title: `${failedAuto.length} Automation Execution(s) Pending Retry / Failed`,
      summary: 'Automated notifications or rules encountered failures awaiting retry or cancellation.',
      recommendation: 'Inspect Automation Execution Queue to resolve provider/consent errors and retry.',
      ruleBasis: 'AutomationExecution status in [retrying, failed].',
      supportingMetrics: [{ label: 'Actionable Runs', value: String(failedAuto.length) }],
      drilldownPath: '/app/automation/executions',
      isMockRuleInsight: true,
      generatedAt: nowIso,
    });
  }

  const { profitability } = buildFinancialAndProfitabilityReports(db, tenantId, dateFrom, dateTo);
  if (profitability.products.length > 0) {
    insights.push({
      id: `ins-${tenantId}-margin`,
      tenantId,
      category: 'margin',
      severity: 'info',
      title: `Estimated Gross Margin Across Invoiced Goods: ${profitability.overallMarginPercent}%`,
      summary: `Based on ${currency} ${profitability.totalInvoicedNetValue} net invoiced revenue vs ${currency} ${profitability.totalApplicableWacCost} applicable WAC cost.`,
      recommendation: 'Review product margins net of rebates and credit notes.',
      ruleBasis: '(Net Invoiced Taxable Value - Units * WAC) / Net Invoiced Taxable Value.',
      supportingMetrics: [
        { label: 'Net Invoiced', value: `${currency} ${profitability.totalInvoicedNetValue}` },
        { label: 'Est. Margin', value: `${currency} ${profitability.totalEstimatedGrossMargin}` },
      ],
      drilldownPath: '/app/analytics/operations',
      isMockRuleInsight: true,
      generatedAt: nowIso,
    });
  }

  return insights;
}

// ==================== ALLOWLISTED CUSTOM REPORT BUILDER ====================

export const MAX_CUSTOM_REPORT_ROWS = 1000;

export const CUSTOM_REPORT_CATALOG: CustomReportCatalog = {
  maxExportRows: MAX_CUSTOM_REPORT_ROWS,
  datasets: [
    {
      id: 'sales_orders',
      label: 'Sales Orders Register',
      description: 'Wholesale sales order bookings, fulfilment progress, and order totals.',
      requiredPermission: 'sales.view',
      defaultColumns: ['orderNumber', 'orderDate', 'customerName', 'warehouseName', 'status', 'grandTotal'],
      statuses: ['draft', 'confirmed', 'picking', 'packing', 'dispatched', 'delivered', 'cancelled'],
      fields: [
        { key: 'orderNumber', label: 'Order #', dataType: 'string' },
        { key: 'orderDate', label: 'Order Date', dataType: 'date' },
        { key: 'customerName', label: 'Customer', dataType: 'string' },
        { key: 'warehouseName', label: 'Warehouse', dataType: 'string' },
        { key: 'totalQuantity', label: 'Ordered Qty', dataType: 'number' },
        { key: 'dispatchedQuantity', label: 'Dispatched Qty', dataType: 'number' },
        { key: 'status', label: 'Status', dataType: 'string' },
        { key: 'paymentStatus', label: 'Payment Status', dataType: 'string' },
        { key: 'grandTotal', label: 'Grand Total', dataType: 'currency' },
      ],
    },
    {
      id: 'sales_invoices',
      label: 'Sales Tax Invoices',
      description: 'Customer invoices with GST totals, collections, and outstanding receivables.',
      requiredPermission: 'sales.view',
      defaultColumns: ['invoiceNumber', 'invoiceDate', 'dueDate', 'customerName', 'status', 'grandTotal', 'outstandingAmount'],
      statuses: ['draft', 'issued', 'partially_paid', 'paid', 'overdue', 'cancelled', 'credited'],
      fields: [
        { key: 'invoiceNumber', label: 'Invoice #', dataType: 'string' },
        { key: 'orderNumber', label: 'Sales Order #', dataType: 'string' },
        { key: 'invoiceDate', label: 'Invoice Date', dataType: 'date' },
        { key: 'dueDate', label: 'Due Date', dataType: 'date' },
        { key: 'customerName', label: 'Customer', dataType: 'string' },
        { key: 'taxableValue', label: 'Taxable Value', dataType: 'currency' },
        { key: 'grandTotal', label: 'Grand Total', dataType: 'currency' },
        { key: 'paidAmount', label: 'Paid Amount', dataType: 'currency' },
        { key: 'outstandingAmount', label: 'Outstanding', dataType: 'currency' },
        { key: 'status', label: 'Status', dataType: 'string' },
      ],
    },
    {
      id: 'purchase_orders',
      label: 'Purchase Orders Register',
      description: 'Supplier purchase orders, expected dates, received quantities, and spend.',
      requiredPermission: 'purchases.view',
      defaultColumns: ['poNumber', 'orderDate', 'expectedDeliveryDate', 'supplierName', 'status', 'grandTotal'],
      statuses: ['draft', 'approved', 'sent_to_supplier', 'confirmed', 'partially_received', 'fully_received', 'cancelled'],
      fields: [
        { key: 'poNumber', label: 'PO #', dataType: 'string' },
        { key: 'orderDate', label: 'Order Date', dataType: 'date' },
        { key: 'expectedDeliveryDate', label: 'Expected Date', dataType: 'date' },
        { key: 'supplierName', label: 'Supplier', dataType: 'string' },
        { key: 'destinationWarehouseName', label: 'Warehouse', dataType: 'string' },
        { key: 'totalOrderedQuantity', label: 'Ordered Qty', dataType: 'number' },
        { key: 'totalReceivedQuantity', label: 'Received Qty', dataType: 'number' },
        { key: 'grandTotal', label: 'Grand Total', dataType: 'currency' },
        { key: 'status', label: 'Status', dataType: 'string' },
      ],
    },
    {
      id: 'inventory_stock',
      label: 'Warehouse Inventory Valuation',
      description: 'Stock quantities across warehouses priced using live WAC.',
      requiredPermission: 'inventory.view',
      defaultColumns: ['sku', 'productName', 'warehouseName', 'availableQuantity', 'reservedQuantity', 'unitWacCost', 'stockValue'],
      statuses: ['all'],
      fields: [
        { key: 'sku', label: 'SKU', dataType: 'string' },
        { key: 'productName', label: 'Product Name', dataType: 'string' },
        { key: 'warehouseName', label: 'Warehouse', dataType: 'string' },
        { key: 'availableQuantity', label: 'Available Qty', dataType: 'number' },
        { key: 'reservedQuantity', label: 'Reserved Qty', dataType: 'number' },
        { key: 'damagedQuantity', label: 'Damaged Qty', dataType: 'number' },
        { key: 'unitWacCost', label: 'Unit WAC', dataType: 'currency' },
        { key: 'stockValue', label: 'Sellable Value', dataType: 'currency' },
      ],
    },
    {
      id: 'deliveries',
      label: 'Deliveries & POD Register',
      description: 'Logistics delivery tasks, assigned staff, attempt counts, and POD statuses.',
      requiredPermission: 'logistics.view',
      defaultColumns: ['deliveryNumber', 'shipmentNumber', 'customerName', 'assignedEmployeeName', 'scheduledDate', 'status'],
      statuses: ['pending_assignment', 'assigned', 'out_for_delivery', 'partially_delivered', 'rescheduled', 'failed', 'delivered', 'cancelled'],
      fields: [
        { key: 'deliveryNumber', label: 'Delivery #', dataType: 'string' },
        { key: 'shipmentNumber', label: 'Shipment #', dataType: 'string' },
        { key: 'orderNumber', label: 'Order #', dataType: 'string' },
        { key: 'customerName', label: 'Customer', dataType: 'string' },
        { key: 'assignedEmployeeName', label: 'Driver', dataType: 'string' },
        { key: 'scheduledDate', label: 'Scheduled Date', dataType: 'date' },
        { key: 'attemptCount', label: 'Attempts', dataType: 'number' },
        { key: 'status', label: 'Status', dataType: 'string' },
      ],
    },
    {
      id: 'general_ledger',
      label: 'Posted General Ledger Journals',
      description: 'Posted double-entry GL journal headers with balanced totals.',
      requiredPermission: 'finance.view_reports',
      defaultColumns: ['journalNumber', 'entryDate', 'sourceEventType', 'sourceDocumentNumber', 'totalDebit', 'status'],
      statuses: ['posted', 'reversed'],
      fields: [
        { key: 'journalNumber', label: 'Journal #', dataType: 'string' },
        { key: 'entryDate', label: 'Entry Date', dataType: 'date' },
        { key: 'periodName', label: 'Fiscal Period', dataType: 'string' },
        { key: 'sourceEventType', label: 'Source Event', dataType: 'string' },
        { key: 'sourceDocumentNumber', label: 'Document #', dataType: 'string' },
        { key: 'memo', label: 'Memo', dataType: 'string' },
        { key: 'totalDebit', label: 'Total Dr/Cr', dataType: 'currency' },
        { key: 'status', label: 'Status', dataType: 'string' },
      ],
    },
  ],
};

export function runAllowlistedCustomReport(
  db: MockDatabaseState,
  tenantId: string,
  req: CustomReportRunRequest,
): { ok: true; response: CustomReportRunResponse } | { ok: false; status: number; code: string; message: string; spec?: CustomReportDatasetSpec } {
  const spec = CUSTOM_REPORT_CATALOG.datasets.find((d) => d.id === req.dataset);
  if (!spec) {
    return { ok: false, status: 400, code: 'INVALID_REPORT_DATASET', message: `Unsupported dataset "${req.dataset}".` };
  }

  const allowedKeys = new Set(spec.fields.map((f) => f.key));
  const requestedCols = req.columns.length > 0 ? req.columns : spec.defaultColumns;
  const invalidCol = requestedCols.find((c) => !allowedKeys.has(c));
  if (invalidCol) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REPORT_FIELD',
      message: `Field "${invalidCol}" is not in the allowlisted catalog for ${spec.label}.`,
      spec,
    };
  }

  const { currency, timezone } = getTenantMeta(db, tenantId);
  const selectedFields = requestedCols.map((k) => spec.fields.find((f) => f.key === k)!);
  const search = (req.search ?? '').trim().toLowerCase();
  const statusFilter = req.status && req.status !== 'all' ? req.status : '';

  let rawRows: Array<Record<string, string | number | null>> = [];

  if (spec.id === 'sales_orders') {
    rawRows = db.salesOrders
      .filter((o) => o.tenantId === tenantId)
      .filter((o) => (!req.dateFrom || o.orderDate >= req.dateFrom) && (!req.dateTo || o.orderDate <= req.dateTo))
      .filter((o) => !statusFilter || o.status === statusFilter)
      .map((o) => ({
        orderNumber: o.orderNumber,
        orderDate: o.orderDate,
        customerName: o.customerName,
        warehouseName: o.warehouseName,
        totalQuantity: o.totalQuantity,
        dispatchedQuantity: o.dispatchedQuantity,
        status: o.status,
        paymentStatus: o.paymentStatus,
        grandTotal: minorToDecimalString(toMinorUnits(o.grandTotal)),
      }));
  } else if (spec.id === 'sales_invoices') {
    rawRows = db.salesInvoices
      .filter((i) => i.tenantId === tenantId)
      .filter((i) => (!req.dateFrom || i.invoiceDate >= req.dateFrom) && (!req.dateTo || i.invoiceDate <= req.dateTo))
      .filter((i) => !statusFilter || i.status === statusFilter)
      .map((i) => ({
        invoiceNumber: i.invoiceNumber,
        orderNumber: i.orderNumber,
        invoiceDate: i.invoiceDate,
        dueDate: i.dueDate,
        customerName: i.customerName,
        taxableValue: minorToDecimalString(toMinorUnits(i.taxableValue)),
        grandTotal: minorToDecimalString(toMinorUnits(i.grandTotal)),
        paidAmount: minorToDecimalString(toMinorUnits(i.paidAmount)),
        outstandingAmount: minorToDecimalString(toMinorUnits(i.outstandingAmount)),
        status: i.status,
      }));
  } else if (spec.id === 'purchase_orders') {
    rawRows = db.purchaseOrders
      .filter((p) => p.tenantId === tenantId)
      .filter((p) => (!req.dateFrom || p.orderDate >= req.dateFrom) && (!req.dateTo || p.orderDate <= req.dateTo))
      .filter((p) => !statusFilter || p.status === statusFilter)
      .map((p) => ({
        poNumber: p.poNumber,
        orderDate: p.orderDate,
        expectedDeliveryDate: p.expectedDeliveryDate,
        supplierName: p.supplierName,
        destinationWarehouseName: p.destinationWarehouseName,
        totalOrderedQuantity: p.totalOrderedQuantity,
        totalReceivedQuantity: p.totalReceivedQuantity,
        grandTotal: minorToDecimalString(toMinorUnits(p.grandTotal)),
        status: p.status,
      }));
  } else if (spec.id === 'inventory_stock') {
    rawRows = db.inventoryStocks
      .filter((st) => st.tenantId === tenantId)
      .map((st) => {
        const prod = db.products.find((p) => p.id === st.productId && p.tenantId === tenantId);
        const wh = db.warehouses.find((w) => w.id === st.warehouseId && w.tenantId === tenantId);
        const wac = getInventoryWacMinor(db, tenantId, st.productId, st.variantId);
        const sellVal = Math.round((st.availableQuantity + st.reservedQuantity) * wac);
        return {
          sku: prod?.sku ?? st.productId,
          productName: prod?.name ?? st.productId,
          warehouseName: wh?.name ?? st.warehouseId,
          availableQuantity: st.availableQuantity,
          reservedQuantity: st.reservedQuantity,
          damagedQuantity: st.damagedQuantity,
          unitWacCost: minorToDecimalString(wac),
          stockValue: minorToDecimalString(sellVal),
        };
      });
  } else if (spec.id === 'deliveries') {
    rawRows = db.deliveryTasks
      .filter((d) => d.tenantId === tenantId)
      .filter((d) => (!req.dateFrom || d.scheduledDate >= req.dateFrom) && (!req.dateTo || d.scheduledDate <= req.dateTo))
      .filter((d) => !statusFilter || d.status === statusFilter)
      .map((d) => ({
        deliveryNumber: d.deliveryNumber,
        shipmentNumber: d.shipmentNumber,
        orderNumber: d.orderNumber,
        customerName: d.customerName,
        assignedEmployeeName: d.assignedEmployeeName ?? 'Unassigned',
        scheduledDate: d.scheduledDate,
        attemptCount: d.attemptCount,
        status: d.status,
      }));
  } else if (spec.id === 'general_ledger') {
    rawRows = db.journalEntries
      .filter((j) => j.tenantId === tenantId && (j.status === 'posted' || j.status === 'reversed'))
      .filter((j) => (!req.dateFrom || j.entryDate >= req.dateFrom) && (!req.dateTo || j.entryDate <= req.dateTo))
      .filter((j) => !statusFilter || j.status === statusFilter)
      .map((j) => ({
        journalNumber: j.journalNumber,
        entryDate: j.entryDate,
        periodName: j.periodName,
        sourceEventType: j.sourceEventType,
        sourceDocumentNumber: j.sourceDocumentNumber ?? '',
        memo: j.memo,
        totalDebit: j.totalDebit,
        status: j.status,
      }));
  }

  if (search) {
    rawRows = rawRows.filter((row) =>
      Object.values(row).some((val) => String(val ?? '').toLowerCase().includes(search)),
    );
  }

  const totalMatchedRows = rawRows.length;
  const truncated = totalMatchedRows > MAX_CUSTOM_REPORT_ROWS;
  const bounded = rawRows.slice(0, MAX_CUSTOM_REPORT_ROWS).map((row) => {
    const projected: Record<string, string | number | null> = {};
    for (const k of requestedCols) {
      projected[k] = row[k] ?? null;
    }
    return projected;
  });

  return {
    ok: true,
    response: {
      dataset: spec.id,
      datasetLabel: spec.label,
      timezone,
      currency,
      columns: selectedFields,
      rows: bounded,
      totalMatchedRows,
      truncatedToLimit: truncated,
      generatedAt: new Date().toISOString(),
    },
  };
}
