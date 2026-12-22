import { hasPermission } from '@/lib/permissions';
import type {
  CreateSalesOrderPayload,
  CreateSalesQuotationPayload,
  SalesDashboardMetrics,
  SalesLineItem,
  SalesOrder,
  SalesOrderItem,
  SalesQuotation,
} from '@/features/sales/types/sales';
import { calculateGstDocumentSummary, roundMoney } from '@/utils/gst';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  getStockAvailability,
  releaseReservedStockForLine,
  reserveStockForOrderLine,
} from '../phase3InventoryOps';
import { syncPartySubledgerBalances } from '../phase4PostingEngine';
import { emitDomainEvent } from '../phase5AutomationEngine';
import { nextDocumentNumber } from '../referenceNumbers';

function paginateList<T>(items: T[], page = 1, pageSize = 10) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

export function handleSalesMockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // Sales Dashboard
  const dashMatch = path.match(/^\/tenants\/([^/]+)\/sales\/dashboard\/$/);
  if (dashMatch && method === 'GET') {
    const tenantId = dashMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'sales.view');

    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '';

    let orders = db.salesOrders.filter((so) => so.tenantId === tenantId);
    if (dateFrom) orders = orders.filter((so) => so.orderDate >= dateFrom);
    if (dateTo) orders = orders.filter((so) => so.orderDate <= dateTo);

    const invoices = db.salesInvoices.filter((inv) => inv.tenantId === tenantId);

    const statusCounts = new Map<string, { label: string; count: number; value: number }>();
    const customerAgg = new Map<string, { customerId: string; customerName: string; orderCount: number; totalValue: number }>();
    const productAgg = new Map<string, { productId: string; productName: string; sku: string; totalQuantity: number; totalRevenue: number }>();
    const catAgg = new Map<string, number>();
    const monthAgg = new Map<string, number>();

    for (const so of orders) {
      const st = statusCounts.get(so.status) ?? { label: so.status.replace(/_/g, ' '), count: 0, value: 0 };
      st.count += 1;
      st.value = roundMoney(st.value + so.grandTotal);
      statusCounts.set(so.status, st);

      if (so.status !== 'cancelled') {
        const curCust = customerAgg.get(so.customerId) ?? {
          customerId: so.customerId,
          customerName: so.customerName,
          orderCount: 0,
          totalValue: 0,
        };
        curCust.orderCount += 1;
        curCust.totalValue = roundMoney(curCust.totalValue + so.grandTotal);
        customerAgg.set(so.customerId, curCust);

        const month = so.orderDate.slice(0, 7);
        monthAgg.set(month, roundMoney((monthAgg.get(month) ?? 0) + so.grandTotal));

        for (const item of so.items) {
          const curProd = productAgg.get(item.productId) ?? {
            productId: item.productId,
            productName: item.productName,
            sku: item.sku,
            totalQuantity: 0,
            totalRevenue: 0,
          };
          curProd.totalQuantity += item.quantity;
          curProd.totalRevenue = roundMoney(curProd.totalRevenue + item.lineTotal);
          productAgg.set(item.productId, curProd);

          const prod = db.products.find((p) => p.id === item.productId);
          const catName = prod?.categoryName ?? 'General';
          catAgg.set(catName, roundMoney((catAgg.get(catName) ?? 0) + item.lineTotal));
        }
      }
    }

    const metrics: SalesDashboardMetrics = {
      totalOrders: orders.length,
      pendingOrders: orders.filter((o) => ['draft', 'pending_approval'].includes(o.status)).length,
      confirmedOrders: orders.filter((o) => o.status === 'confirmed').length,
      awaitingFulfilment: orders.filter((o) =>
        ['confirmed', 'picking', 'packing', 'ready_for_dispatch', 'partially_dispatched'].includes(o.status),
      ).length,
      completedOrders: orders.filter((o) => ['dispatched', 'delivered'].includes(o.status)).length,
      totalSalesValue: roundMoney(
        orders.filter((o) => o.status !== 'cancelled').reduce((acc, o) => acc + o.grandTotal, 0),
      ),
      outstandingSalesValue: roundMoney(
        invoices.filter((i) => !['cancelled', 'draft'].includes(i.status)).reduce((acc, i) => acc + i.outstandingAmount, 0),
      ),
      statusDistribution: Array.from(statusCounts.entries()).map(([status, v]) => ({ status, ...v })),
      salesByCustomer: Array.from(customerAgg.values()).sort((a, b) => b.totalValue - a.totalValue),
      topSellingProducts: Array.from(productAgg.values())
        .sort((a, b) => b.totalRevenue - a.totalRevenue)
        .slice(0, 6),
      salesByCategory: Array.from(catAgg.entries()).map(([categoryName, value]) => ({
        categoryName,
        value,
      })),
      monthlySales: Array.from(monthAgg.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, value]) => ({ month, value })),
    };

    return { matched: true, data: metrics };
  }

  // Sales Quotations List & Create
  const quoListMatch = path.match(/^\/tenants\/([^/]+)\/sales\/quotations\/$/);
  if (quoListMatch) {
    const tenantId = quoListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'sales.view');
      let list = db.salesQuotations.filter((q) => q.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (search) {
        list = list.filter(
          (q) =>
            q.quotationNumber.toLowerCase().includes(search) ||
            q.customerName.toLowerCase().includes(search),
        );
      }
      if (status && status !== 'all') list = list.filter((q) => q.status === status);
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'sales.create_quotation');
      const body = parseBody<CreateSalesQuotationPayload>(config.data);
      const membership = requireTenantMembership(config, user, tenantId) as { permissions: string[] };
      const built = buildSalesDocumentCalculation(db, tenantId, body, hasPermission(membership.permissions as never, 'sales.approve_discount'));
      const nowIso = new Date().toISOString();
      const created: SalesQuotation = {
        id: `quo-${Date.now()}`,
        tenantId,
        quotationNumber: nextDocumentNumber(db.docSequences, tenantId, 'QUO'),
        customerId: built.customer.id,
        customerName: built.customer.name,
        customerGstin: built.customer.tax.gstin,
        customerGroupName: built.customer.groupName,
        pricingLevel: built.customer.pricing.defaultPriceLevel,
        quotationDate: body.quotationDate,
        expiryDate: body.expiryDate,
        billingAddress: built.billingAddress,
        shippingAddress: built.shippingAddress,
        warehouseId: built.warehouse.id,
        warehouseName: built.warehouse.name,
        supplyType: built.gstSummary.supplyType,
        pricingMode: built.gstSummary.pricingMode,
        items: built.lines,
        subtotal: built.gstSummary.subtotalGross,
        itemDiscounts: built.gstSummary.itemDiscountTotal,
        orderDiscount: built.gstSummary.orderDiscountAmount,
        additionalCharges: built.gstSummary.additionalCharges,
        taxableValue: built.gstSummary.taxableValue,
        cgstTotal: built.gstSummary.cgstTotal,
        sgstTotal: built.gstSummary.sgstTotal,
        igstTotal: built.gstSummary.igstTotal,
        roundOff: built.gstSummary.roundOff,
        grandTotal: built.gstSummary.grandTotal,
        status: 'draft',
        notes: body.notes?.trim() || undefined,
        termsAndConditions: body.termsAndConditions?.trim() || undefined,
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.salesQuotations.unshift(created);
      return { matched: true, data: created };
    }
  }

  // Quotation Actions
  const quoActionMatch = path.match(/^\/tenants\/([^/]+)\/sales\/quotations\/([^/]+)\/([^/]+)\/$/);
  if (quoActionMatch && method === 'POST') {
    const [, tenantId, quoId, action] = quoActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'sales.create_quotation');
    const quo = db.salesQuotations.find((q) => q.id === quoId && q.tenantId === tenantId);
    if (!quo) throw makeError(config, 404, 'QUOTATION_NOT_FOUND', 'Sales quotation not found.');
    const nowIso = new Date().toISOString();

    if (action === 'send') {
      if (quo.status !== 'draft') throw makeError(config, 400, 'INVALID_TRANSITION', 'Only drafts can be sent.');
      quo.status = 'sent';
      quo.updatedAt = nowIso;
      return { matched: true, data: quo };
    }
    if (action === 'accept') {
      if (['rejected', 'expired', 'converted'].includes(quo.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Quotation cannot be accepted in its current status.');
      }
      quo.status = 'accepted';
      quo.updatedAt = nowIso;
      return { matched: true, data: quo };
    }
    if (action === 'reject') {
      if (quo.status === 'converted') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Converted quotation cannot be rejected.');
      }
      quo.status = 'rejected';
      quo.updatedAt = nowIso;
      return { matched: true, data: quo };
    }
    if (action === 'duplicate') {
      const copy: SalesQuotation = {
        ...quo,
        id: `quo-${Date.now()}`,
        quotationNumber: nextDocumentNumber(db.docSequences, tenantId!, 'QUO'),
        status: 'draft',
        convertedOrderId: undefined,
        convertedOrderNumber: undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.salesQuotations.unshift(copy);
      return { matched: true, data: copy };
    }
    if (action === 'convert-to-order') {
      requireTenantMembership(config, user, tenantId!, 'sales.create_order');
      if (['expired', 'rejected', 'converted'].includes(quo.status)) {
        throw makeError(
          config,
          400,
          'QUOTATION_INELIGIBLE',
          'Expired, rejected, or already converted quotations cannot be converted into orders.',
        );
      }
      const customer = db.customers.find((c) => c.id === quo.customerId && c.tenantId === tenantId);
      if (!customer) throw makeError(config, 404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
      const membership = requireTenantMembership(config, user, tenantId!) as { permissions: string[] };

      let order: SalesOrder;
      try {
        order = createSalesOrderFromPayload(
          db,
          tenantId!,
          user.fullName,
          {
            customerId: quo.customerId,
            warehouseId: quo.warehouseId,
            orderDate: nowIso.slice(0, 10),
            paymentTerms: customer.financial.paymentTerms,
            billingAddress: quo.billingAddress,
            shippingAddress: quo.shippingAddress,
            pricingMode: quo.pricingMode,
            orderDiscount: quo.orderDiscount,
            additionalCharges: quo.additionalCharges,
            quotationId: quo.id,
            notes: quo.notes,
            items: quo.items.map((i) => ({
              productId: i.productId,
              variantId: i.variantId,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              discountPercent: i.discountPercent,
              gstRate: i.gstRate,
              hsnCode: i.hsnCode,
            })),
          },
          hasPermission(membership.permissions as never, 'sales.approve_discount'),
        );
      } catch (err) {
        throw makeError(
          config,
          400,
          'SALES_ORDER_VALIDATION_ERROR',
          err instanceof Error ? err.message : 'Invalid sales order conversion.',
        );
      }
      order.quotationNumber = quo.quotationNumber;
      db.salesOrders.unshift(order);
      quo.status = 'converted';
      quo.convertedOrderId = order.id;
      quo.convertedOrderNumber = order.orderNumber;
      quo.updatedAt = nowIso;
      return { matched: true, data: { quotation: quo, order } };
    }
  }

  // Sales Orders List & Create
  const soListMatch = path.match(/^\/tenants\/([^/]+)\/sales\/orders\/$/);
  if (soListMatch) {
    const tenantId = soListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'sales.view');
      let list = db.salesOrders.filter((so) => so.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const customerId = (params.customerId as string | undefined) ?? query.get('customerId') ?? 'all';
      const warehouseId = (params.warehouseId as string | undefined) ?? query.get('warehouseId') ?? 'all';
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const paymentStatus = (params.paymentStatus as string | undefined) ?? query.get('paymentStatus') ?? 'all';
      const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '';
      const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '';

      if (search) {
        list = list.filter(
          (so) =>
            so.orderNumber.toLowerCase().includes(search) ||
            so.customerName.toLowerCase().includes(search) ||
            (so.customerReference ?? '').toLowerCase().includes(search),
        );
      }
      if (customerId && customerId !== 'all') list = list.filter((so) => so.customerId === customerId);
      if (warehouseId && warehouseId !== 'all') list = list.filter((so) => so.warehouseId === warehouseId);
      if (status && status !== 'all') list = list.filter((so) => so.status === status);
      if (paymentStatus && paymentStatus !== 'all') {
        list = list.filter((so) => so.paymentStatus === paymentStatus);
      }
      if (dateFrom) list = list.filter((so) => so.orderDate >= dateFrom);
      if (dateTo) list = list.filter((so) => so.orderDate <= dateTo);

      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const page = Number(params.page ?? query.get('page') ?? 1);
      const pageSize = Number(params.pageSize ?? query.get('pageSize') ?? 10);
      return { matched: true, data: paginateList(list, page, pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'sales.create_order');
      const membership = requireTenantMembership(config, user, tenantId) as { permissions: string[] };
      const body = parseBody<CreateSalesOrderPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:so_create:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      const canApproveDiscount = hasPermission(membership.permissions as never, 'sales.approve_discount');
      let order: SalesOrder;
      try {
        order = createSalesOrderFromPayload(db, tenantId, user.fullName, body, canApproveDiscount);
      } catch (err) {
        throw makeError(
          config,
          400,
          'SALES_ORDER_VALIDATION_ERROR',
          err instanceof Error ? err.message : 'Invalid sales order payload.',
        );
      }
      db.salesOrders.unshift(order);

      if (body.confirmImmediately) {
        requireTenantMembership(config, user, tenantId, 'sales.confirm_order');
        confirmOrderWithReservation(db, order, user.fullName, false, makeError, config);
      }
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:so_create:${body.idempotencyKey}`] = order;
      }

      return { matched: true, data: order };
    }
  }

  // Sales Order Detail
  const soDetailMatch = path.match(/^\/tenants\/([^/]+)\/sales\/orders\/([^/]+)\/$/);
  if (soDetailMatch && method === 'GET') {
    const [, tenantId, orderId] = soDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'sales.view');
    const order = db.salesOrders.find((so) => so.id === orderId && so.tenantId === tenantId);
    if (!order) throw makeError(config, 404, 'ORDER_NOT_FOUND', 'Sales order not found.');

    const invoices = db.salesInvoices.filter((i) => i.tenantId === tenantId && i.salesOrderId === order.id);
    const dispatches = db.dispatches.filter((d) => d.tenantId === tenantId && d.salesOrderId === order.id);
    const pickingLists = db.pickingLists.filter((p) => p.tenantId === tenantId && p.salesOrderId === order.id);
    const packingRecords = db.packingRecords.filter((p) => p.tenantId === tenantId && p.salesOrderId === order.id);
    const payments = db.payments.filter(
      (p) =>
        p.tenantId === tenantId &&
        p.direction === 'inbound_customer' &&
        invoices.some((i) => i.id === p.documentId),
    );
    const customer = db.customers.find((c) => c.id === order.customerId && c.tenantId === tenantId);

    return {
      matched: true,
      data: {
        order,
        customer,
        invoices,
        dispatches,
        pickingLists,
        packingRecords,
        payments,
      },
    };
  }

  // Sales Order Actions: confirm, cancel, approve-credit
  const soActionMatch = path.match(/^\/tenants\/([^/]+)\/sales\/orders\/([^/]+)\/([^/]+)\/$/);
  if (soActionMatch && method === 'POST') {
    const [, tenantId, orderId, action] = soActionMatch;
    const user = requireAuthUser(config);
    const order = db.salesOrders.find((so) => so.id === orderId && so.tenantId === tenantId);
    if (!order) throw makeError(config, 404, 'ORDER_NOT_FOUND', 'Sales order not found.');
    const nowIso = new Date().toISOString();

    if (action === 'approve-credit') {
      requireTenantMembership(config, user, tenantId!, 'sales.approve_discount');
      order.creditOverrideApproved = true;
      order.creditOverrideByName = user.fullName;
      if (order.status === 'pending_approval') order.status = 'draft';
      order.updatedAt = nowIso;
      return { matched: true, data: order };
    }

    if (action === 'confirm') {
      requireTenantMembership(config, user, tenantId!, 'sales.confirm_order');
      const body = parseBody<{
        allowPartialReservation?: boolean;
        approveCreditOverride?: boolean;
        idempotencyKey?: string;
      }>(config.data ?? {});
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:so_confirm:${order.id}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (body.approveCreditOverride) {
        requireTenantMembership(config, user, tenantId!, 'sales.approve_discount');
        order.creditOverrideApproved = true;
        order.creditOverrideByName = user.fullName;
      }
      if (order.creditLimitWarning && !order.creditOverrideApproved) {
        order.status = 'pending_approval';
        order.updatedAt = nowIso;
        throw makeError(
          config,
          400,
          'CREDIT_LIMIT_APPROVAL_REQUIRED',
          `${order.creditLimitWarning} Credit override approval is required before confirming.`,
        );
      }

      confirmOrderWithReservation(
        db,
        order,
        user.fullName,
        Boolean(body.allowPartialReservation),
        makeError,
        config,
      );
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:so_confirm:${order.id}:${body.idempotencyKey}`] = order;
      }
      return { matched: true, data: order };
    }

    if (action === 'cancel') {
      requireTenantMembership(config, user, tenantId!, 'sales.cancel_order');
      if (order.dispatchedQuantity > 0 || ['dispatched', 'delivered', 'cancelled'].includes(order.status)) {
        throw makeError(
          config,
          400,
          'CANNOT_CANCEL_DISPATCHED_ORDER',
          'Orders with dispatched shipments or already delivered/cancelled cannot be cancelled.',
        );
      }

      let releasedTotal = 0;
      for (const item of order.items) {
        if (item.reservedQuantity > 0) {
          const rel = releaseReservedStockForLine(db, {
            tenantId: order.tenantId,
            productId: item.productId,
            variantId: item.variantId,
            warehouseId: order.warehouseId,
            quantityToRelease: item.reservedQuantity,
          });
          item.reservedQuantity = Math.max(0, item.reservedQuantity - rel);
          releasedTotal += rel;
        }
      }

      order.reservedQuantity = order.items.reduce((sum, i) => sum + i.reservedQuantity, 0);
      order.stockReserved = false;
      order.status = 'cancelled';
      order.fulfilmentStatus = 'unfulfilled';
      order.updatedAt = nowIso;

      for (const pl of db.pickingLists.filter((p) => p.salesOrderId === order.id)) {
        if (pl.status !== 'completed') pl.status = 'cancelled';
      }

      if (releasedTotal > 0) {
        order.timeline.push({
          id: `tl-${Date.now()}-rel`,
          type: 'reservation_released',
          label: 'Reservation Released',
          actorName: user.fullName,
          details: `Released ${releasedTotal} reserved unit(s) back to warehouse available stock.`,
          timestamp: nowIso,
        });
      }
      order.timeline.push({
        id: `tl-${Date.now()}-can`,
        type: 'cancelled',
        label: 'Order Cancelled',
        actorName: user.fullName,
        details: 'Sales order cancelled before dispatch.',
        timestamp: nowIso,
      });

      return { matched: true, data: order };
    }
  }

  return { matched: false };
}

function buildSalesDocumentCalculation(
  db: ReturnType<typeof getMockDb>,
  tenantId: string,
  payload: Pick<
    CreateSalesQuotationPayload,
    'customerId' | 'warehouseId' | 'billingAddress' | 'shippingAddress' | 'pricingMode' | 'orderDiscount' | 'additionalCharges' | 'items'
  >,
  canOverrideFloor: boolean,
) {
  const customer = db.customers.find((c) => c.id === payload.customerId && c.tenantId === tenantId);
  const warehouse = db.warehouses.find((w) => w.id === payload.warehouseId && w.tenantId === tenantId);
  if (!customer || !warehouse) {
    throw new Error('Customer and fulfillment warehouse must belong to the active business.');
  }
  if (!payload.items || payload.items.length === 0) {
    throw new Error('At least one product line item is required.');
  }

  const billingAddress = payload.billingAddress ?? customer.billingAddress;
  const shippingAddress = payload.shippingAddress ?? customer.shippingAddress;

  const resolvedItems = payload.items.map((raw) => {
    const product = db.products.find((p) => p.id === raw.productId && p.tenantId === tenantId);
    if (!product || product.status !== 'active') {
      throw new Error(`Product ${product?.name ?? raw.productId} is inactive or unavailable.`);
    }
    const tenant = db.tenants.find((t) => t.id === tenantId);
    const regime = tenant?.registration.taxRegistrationType ?? 'Regular GST';
    if (regime !== 'Regular GST' && Number(raw.gstRate || 0) > 0) {
      throw new Error(
        `Tenant tax registration "${regime}" does not charge Indian GST. Set line GST rate to 0%.`,
      );
    }
    const variant = raw.variantId ? product.variants.find((v) => v.id === raw.variantId) : undefined;
    const netUnitPrice = roundMoney(Number(raw.unitPrice) * (1 - Number(raw.discountPercent || 0) / 100));
    if (netUnitPrice < product.minSellingPrice && !canOverrideFloor) {
      throw new Error(
        `Net price (${netUnitPrice}) for ${product.name} is below minimum selling price (${product.minSellingPrice}) and requires discount override permission.`,
      );
    }
    return { raw, product, variant };
  });

  const gstSummary = calculateGstDocumentSummary({
    sourceState: warehouse.address.state,
    placeOfSupplyState: shippingAddress.state || billingAddress.state,
    pricingMode: payload.pricingMode ?? 'tax_exclusive',
    orderDiscountAmount: payload.orderDiscount ?? 0,
    additionalCharges: payload.additionalCharges ?? 0,
    lines: resolvedItems.map(({ raw }) => ({
      quantity: Number(raw.quantity),
      unitPrice: Number(raw.unitPrice),
      discountPercent: Number(raw.discountPercent || 0),
      gstRate: Number(raw.gstRate),
      hsnCode: raw.hsnCode,
    })),
  });

  const lines: SalesLineItem[] = resolvedItems.map(({ raw, product, variant }, idx) => {
    const calc = gstSummary.lines[idx]!;
    return {
      id: `sli-${Date.now()}-${idx}`,
      productId: product.id,
      productName: product.name,
      sku: variant?.sku ?? product.sku,
      hsnCode: raw.hsnCode,
      variantId: variant?.id ?? null,
      variantName: variant?.name,
      unitName: product.primaryUnitName,
      quantity: Math.max(1, Number(raw.quantity)),
      unitPrice: Number(raw.unitPrice),
      minSellingPrice: product.minSellingPrice,
      discountPercent: Number(raw.discountPercent || 0),
      discountAmount: calc.discountAmount,
      gstRate: Number(raw.gstRate),
      taxableValue: calc.taxableValue,
      cgstAmount: calc.cgstAmount,
      sgstAmount: calc.sgstAmount,
      igstAmount: calc.igstAmount,
      lineTotal: calc.lineTotal,
      priceOverridden: Number(raw.unitPrice) !== product.wholesalePrice,
    };
  });

  return { customer, warehouse, billingAddress, shippingAddress, gstSummary, lines };
}

export function createSalesOrderFromPayload(
  db: ReturnType<typeof getMockDb>,
  tenantId: string,
  actorName: string,
  payload: CreateSalesOrderPayload,
  canOverrideFloor: boolean,
): SalesOrder {
  syncPartySubledgerBalances(db, tenantId);
  const built = buildSalesDocumentCalculation(db, tenantId, payload, canOverrideFloor);
  const nowIso = new Date().toISOString();
  const salesExec = payload.salesExecutiveId
    ? db.employees.find((e) => e.id === payload.salesExecutiveId && e.tenantId === tenantId)
    : undefined;

  const projectedBalance = roundMoney(
    built.customer.financial.outstandingBalance + built.gstSummary.grandTotal,
  );
  const creditLimit = built.customer.financial.creditLimit;
  const creditLimitWarning =
    creditLimit > 0 && projectedBalance > creditLimit
      ? `Projected balance (${projectedBalance.toFixed(2)}) exceeds customer credit limit (${creditLimit.toFixed(2)}).`
      : undefined;

  let shortageCount = 0;
  const orderItems: SalesOrderItem[] = built.lines.map((line) => {
    const avail = getStockAvailability(
      db,
      tenantId,
      line.productId,
      built.warehouse.id,
      line.variantId,
    ).availableQuantity;
    const shortage = Math.max(0, line.quantity - avail);
    if (shortage > 0) shortageCount += 1;
    return {
      ...line,
      reservedQuantity: 0,
      pickedQuantity: 0,
      packedQuantity: 0,
      dispatchedQuantity: 0,
      invoicedQuantity: 0,
      availableAtWarehouseSnapshot: avail,
      shortageQuantity: shortage,
    };
  });

  return {
    id: `so-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    tenantId,
    orderNumber: nextDocumentNumber(db.docSequences, tenantId, 'SO'),
    customerId: built.customer.id,
    customerName: built.customer.name,
    customerContact: built.customer.contactPerson,
    customerEmail: built.customer.email,
    customerPhone: built.customer.phone,
    customerGstin: built.customer.tax.gstin,
    customerGroupName: built.customer.groupName,
    pricingLevel: built.customer.pricing.defaultPriceLevel,
    customerCreditLimit: creditLimit,
    customerOutstandingAtOrder: built.customer.financial.outstandingBalance,
    billingAddress: built.billingAddress,
    shippingAddress: built.shippingAddress,
    warehouseId: built.warehouse.id,
    warehouseName: built.warehouse.name,
    orderDate: payload.orderDate || nowIso.slice(0, 10),
    expectedDeliveryDate: payload.expectedDeliveryDate || undefined,
    salesExecutiveId: salesExec?.id,
    salesExecutiveName: salesExec?.fullName ?? actorName,
    customerReference: payload.customerReference?.trim() || undefined,
    paymentTerms: payload.paymentTerms || built.customer.financial.paymentTerms,
    supplyType: built.gstSummary.supplyType,
    pricingMode: built.gstSummary.pricingMode,
    items: orderItems,
    subtotal: built.gstSummary.subtotalGross,
    itemDiscounts: built.gstSummary.itemDiscountTotal,
    orderDiscount: built.gstSummary.orderDiscountAmount,
    additionalCharges: built.gstSummary.additionalCharges,
    taxableValue: built.gstSummary.taxableValue,
    cgstTotal: built.gstSummary.cgstTotal,
    sgstTotal: built.gstSummary.sgstTotal,
    igstTotal: built.gstSummary.igstTotal,
    roundOff: built.gstSummary.roundOff,
    grandTotal: built.gstSummary.grandTotal,
    totalQuantity: orderItems.reduce((sum, i) => sum + i.quantity, 0),
    reservedQuantity: 0,
    pickedQuantity: 0,
    packedQuantity: 0,
    dispatchedQuantity: 0,
    invoicedQuantity: 0,
    status: creditLimitWarning && !payload.approveCreditOverride ? 'pending_approval' : 'draft',
    paymentStatus: 'unpaid',
    fulfilmentStatus: 'unfulfilled',
    creditLimitWarning,
    creditOverrideApproved: Boolean(payload.approveCreditOverride && canOverrideFloor),
    creditOverrideByName:
      payload.approveCreditOverride && canOverrideFloor ? actorName : undefined,
    stockReserved: false,
    shortageCount,
    quotationId: payload.quotationId,
    notes: payload.notes?.trim() || undefined,
    timeline: [
      {
        id: `tl-${Date.now()}`,
        type: 'created',
        label: 'Order Created',
        actorName,
        details: `Created Sales Order (${orderItems.length} item lines) at ${built.warehouse.name}.`,
        timestamp: nowIso,
      },
    ],
    createdByName: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function confirmOrderWithReservation(
  db: ReturnType<typeof getMockDb>,
  order: SalesOrder,
  actorName: string,
  allowPartialReservation: boolean,
  makeError: Phase2HandlerContext['makeError'],
  config: Phase2HandlerContext['config'],
): void {
  if (order.stockReserved || ['confirmed', 'picking', 'packing', 'dispatched', 'delivered'].includes(order.status)) {
    throw makeError(config, 409, 'ALREADY_CONFIRMED_OR_RESERVED', 'Order stock is already reserved.');
  }
  if (order.status === 'cancelled') {
    throw makeError(config, 400, 'ORDER_CANCELLED', 'Cancelled orders cannot be confirmed.');
  }

  // Pre-check stock shortages across warehouse
  const shortages: Array<{ productId: string; sku: string; productName: string; requested: number; available: number; shortage: number }> = [];
  for (const item of order.items) {
    const avail = getStockAvailability(
      db,
      order.tenantId,
      item.productId,
      order.warehouseId,
      item.variantId,
    ).availableQuantity;
    if (avail < item.quantity) {
      shortages.push({
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        requested: item.quantity,
        available: avail,
        shortage: item.quantity - avail,
      });
    }
  }

  if (shortages.length > 0 && !allowPartialReservation) {
    throw makeError(
      config,
      400,
      'INSUFFICIENT_STOCK',
      `Insufficient available stock for ${shortages.map((s) => `${s.sku} (need ${s.requested}, avail ${s.available})`).join(', ')}. Raise a Purchase Requisition or allow partial reservation.`,
    );
  }

  let totalReserved = 0;
  for (const item of order.items) {
    const res = reserveStockForOrderLine(db, {
      tenantId: order.tenantId,
      productId: item.productId,
      variantId: item.variantId,
      warehouseId: order.warehouseId,
      quantityToReserve: item.quantity,
      allowPartial: allowPartialReservation,
    });
    item.reservedQuantity = res.reserved;
    item.shortageQuantity = res.shortage;
    totalReserved += res.reserved;
  }

  const nowIso = new Date().toISOString();
  order.reservedQuantity = totalReserved;
  order.stockReserved = totalReserved > 0;
  order.shortageCount = order.items.filter((i) => (i.shortageQuantity ?? 0) > 0).length;
  order.status = 'confirmed';
  order.fulfilmentStatus = totalReserved > 0 ? 'reserved' : 'unfulfilled';
  order.updatedAt = nowIso;

  order.timeline.push({
    id: `tl-${Date.now()}-conf`,
    type: 'confirmed',
    label: 'Order Confirmed',
    actorName,
    details: 'Order confirmed for warehouse fulfilment.',
    timestamp: nowIso,
  });

  if (totalReserved > 0) {
    order.timeline.push({
      id: `tl-${Date.now()}-res`,
      type: 'stock_reserved',
      label: 'Stock Reserved',
      actorName: 'System Inventory',
      details: `Reserved ${totalReserved} of ${order.totalQuantity} unit(s) in ${order.warehouseName}.`,
      timestamp: nowIso,
    });
  }

  emitDomainEvent(db, {
    tenantId: order.tenantId,
    eventType: 'order.confirmed',
    entityType: 'sales_order',
    entityId: order.id,
    entityNumber: order.orderNumber,
    actorUserId: db.activeUserId ?? 'system',
    actorName,
    dedupeKey: 'confirmed',
    payload: {
      customerId: order.customerId,
      customerName: order.customerName,
      warehouseName: order.warehouseName,
      orderTotal: order.grandTotal,
      summary: `Order ${order.orderNumber} confirmed for ${order.customerName} at ${order.warehouseName} (${order.totalQuantity} units).`,
    },
    nowIso,
  });
}
