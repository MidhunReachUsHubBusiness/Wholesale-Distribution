import type { PurchaseBill } from '@/features/billing/types/billing';
import type {
  CreateGrnPayload,
  CreatePurchaseOrderPayload,
  CreateRequisitionPayload,
  CreateSupplierQuotationPayload,
  GoodsReceiptItem,
  GoodsReceiptNote,
  PurchaseDashboardMetrics,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseRequisitionRecord,
  SupplierQuotation,
} from '@/features/purchasing/types/purchasing';
import { calculateGstDocumentSummary, roundMoney } from '@/utils/gst';
import type { Phase2HandlerContext } from '../phase2Handlers';
import { getMockDb } from '../mockDb';
import { postGrnReceiptToInventory } from '../phase3InventoryOps';
import {
  AccountingDomainError,
  assertPeriodAllowsPosting,
  postGrnReceiptJournal,
  resolvePeriodForDate,
  updateWacOnGrnReceipt,
} from '../phase4PostingEngine';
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

export function handlePurchaseMockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // Purchasing Dashboard
  const dashMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/dashboard\/$/);
  if (dashMatch && method === 'GET') {
    const tenantId = dashMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'purchases.view');

    const supplierFilter = (params.supplierId as string | undefined) ?? query.get('supplierId') ?? 'all';
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '';

    let orders = db.purchaseOrders.filter((po) => po.tenantId === tenantId);
    if (supplierFilter && supplierFilter !== 'all') {
      orders = orders.filter((po) => po.supplierId === supplierFilter);
    }
    if (dateFrom) orders = orders.filter((po) => po.orderDate >= dateFrom);
    if (dateTo) orders = orders.filter((po) => po.orderDate <= dateTo);

    const statusCounts = new Map<string, { label: string; count: number; value: number }>();
    const supplierAgg = new Map<string, { supplierId: string; supplierName: string; orderCount: number; totalValue: number }>();
    const productAgg = new Map<string, { productId: string; productName: string; sku: string; totalQuantity: number; totalSpend: number }>();
    const monthAgg = new Map<string, number>();

    for (const po of orders) {
      const label = po.status.replace(/_/g, ' ');
      const curStatus = statusCounts.get(po.status) ?? { label, count: 0, value: 0 };
      curStatus.count += 1;
      curStatus.value = roundMoney(curStatus.value + po.grandTotal);
      statusCounts.set(po.status, curStatus);

      if (po.status !== 'cancelled') {
        const curSup = supplierAgg.get(po.supplierId) ?? {
          supplierId: po.supplierId,
          supplierName: po.supplierName,
          orderCount: 0,
          totalValue: 0,
        };
        curSup.orderCount += 1;
        curSup.totalValue = roundMoney(curSup.totalValue + po.grandTotal);
        supplierAgg.set(po.supplierId, curSup);

        const monthKey = po.orderDate.slice(0, 7);
        monthAgg.set(monthKey, roundMoney((monthAgg.get(monthKey) ?? 0) + po.grandTotal));

        for (const item of po.items) {
          const curProd = productAgg.get(item.productId) ?? {
            productId: item.productId,
            productName: item.productName,
            sku: item.sku,
            totalQuantity: 0,
            totalSpend: 0,
          };
          curProd.totalQuantity += item.orderedQuantity;
          curProd.totalSpend = roundMoney(curProd.totalSpend + item.lineTotal);
          productAgg.set(item.productId, curProd);
        }
      }
    }

    const metrics: PurchaseDashboardMetrics = {
      totalOrders: orders.length,
      draftOrders: orders.filter((o) => o.status === 'draft').length,
      pendingApprovals: orders.filter((o) => o.status === 'pending_approval').length,
      awaitingDelivery: orders.filter((o) =>
        ['approved', 'sent_to_supplier', 'confirmed'].includes(o.status),
      ).length,
      partiallyReceivedOrders: orders.filter((o) => o.status === 'partially_received').length,
      completedOrders: orders.filter((o) => ['fully_received', 'closed'].includes(o.status)).length,
      totalPurchaseValue: roundMoney(
        orders.filter((o) => o.status !== 'cancelled').reduce((acc, o) => acc + o.grandTotal, 0),
      ),
      openRequisitionsCount: db.requisitions.filter(
        (r) => r.tenantId === tenantId && ['draft', 'pending_approval', 'approved'].includes(r.status),
      ).length,
      statusDistribution: Array.from(statusCounts.entries()).map(([status, info]) => ({
        status,
        ...info,
      })),
      purchasesBySupplier: Array.from(supplierAgg.values()).sort((a, b) => b.totalValue - a.totalValue),
      topPurchasedProducts: Array.from(productAgg.values())
        .sort((a, b) => b.totalSpend - a.totalSpend)
        .slice(0, 6),
      monthlySpend: Array.from(monthAgg.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([month, value]) => ({ month, value })),
    };

    return { matched: true, data: metrics };
  }

  // Purchase Requisitions List & Create
  const reqListMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/requisitions\/$/);
  if (reqListMatch) {
    const tenantId = reqListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'purchases.view');
      let list = db.requisitions.filter((r) => r.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const priority = (params.priority as string | undefined) ?? query.get('priority') ?? 'all';
      if (search) {
        list = list.filter(
          (r) =>
            r.requisitionNumber.toLowerCase().includes(search) ||
            r.reason.toLowerCase().includes(search) ||
            r.requestedByName.toLowerCase().includes(search) ||
            r.items.some((i) => i.productName.toLowerCase().includes(search) || i.sku.toLowerCase().includes(search)),
        );
      }
      if (status && status !== 'all') list = list.filter((r) => r.status === status);
      if (priority && priority !== 'all') list = list.filter((r) => r.priority === priority);
      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const page = Number(params.page ?? query.get('page') ?? 1);
      const pageSize = Number(params.pageSize ?? query.get('pageSize') ?? 10);
      return { matched: true, data: paginateList(list, page, pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'purchases.create_requisition');
      const body = parseBody<CreateRequisitionPayload>(config.data);
      const warehouse = db.warehouses.find(
        (w) => w.id === body.requiredWarehouseId && w.tenantId === tenantId,
      );
      if (!warehouse) throw makeError(config, 404, 'WAREHOUSE_NOT_FOUND', 'Target warehouse not found.');
      if (!body.items || body.items.length === 0) {
        throw makeError(config, 400, 'EMPTY_ITEMS', 'At least one product item is required.');
      }

      const items = body.items.map((line, idx) => {
        const product = db.products.find((p) => p.id === line.productId && p.tenantId === tenantId);
        if (!product) throw makeError(config, 404, 'PRODUCT_NOT_FOUND', 'Selected product does not exist.');
        const prefSupId = line.preferredSupplierId ?? product.preferredSupplierId ?? null;
        const sup = prefSupId
          ? db.suppliers.find((s) => s.id === prefSupId && s.tenantId === tenantId)
          : undefined;
        return {
          id: `pri-${Date.now()}-${idx}`,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          unitName: product.primaryUnitName,
          requestedQuantity: Math.max(1, Number(line.requestedQuantity)),
          estimatedUnitCost: product.purchasePrice,
          preferredSupplierId: sup?.id ?? null,
          preferredSupplierName: sup?.name,
        };
      });

      const nowIso = new Date().toISOString();
      const created: PurchaseRequisitionRecord = {
        id: `preq-${Date.now()}`,
        tenantId,
        requisitionNumber: nextDocumentNumber(db.docSequences, tenantId, 'PR'),
        requestedByUserId: user.id,
        requestedByName: user.fullName,
        requiredWarehouseId: warehouse.id,
        requiredWarehouseName: warehouse.name,
        requestedDate: nowIso.slice(0, 10),
        requiredDate: body.requiredDate,
        priority: body.priority,
        reason: body.reason.trim(),
        notes: body.notes?.trim() || undefined,
        attachments: [],
        items,
        comments: [],
        status: body.submitForApproval ? 'pending_approval' : 'draft',
        activityHistory: [
          {
            id: `act-${Date.now()}`,
            action: body.submitForApproval ? 'Submitted for Approval' : 'Draft Created',
            actorName: user.fullName,
            details: `${items.length} item line(s) requested for ${warehouse.name}.`,
            createdAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.requisitions.unshift(created);
      return { matched: true, data: created };
    }
  }

  // Requisition Actions
  const reqActionMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/requisitions\/([^/]+)\/([^/]+)\/$/);
  if (reqActionMatch && method === 'POST') {
    const [, tenantId, reqId, action] = reqActionMatch;
    const user = requireAuthUser(config);
    const req = db.requisitions.find((r) => r.id === reqId && r.tenantId === tenantId);
    if (!req) throw makeError(config, 404, 'REQUISITION_NOT_FOUND', 'Purchase requisition not found.');
    const nowIso = new Date().toISOString();

    if (action === 'submit') {
      requireTenantMembership(config, user, tenantId!, 'purchases.create_requisition');
      if (req.status !== 'draft') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only draft requisitions can be submitted.');
      }
      req.status = 'pending_approval';
      req.updatedAt = nowIso;
      req.activityHistory.unshift({
        id: `act-${Date.now()}`,
        action: 'Submitted for Approval',
        actorName: user.fullName,
        details: 'Submitted requisition for manager approval.',
        createdAt: nowIso,
      });
      return { matched: true, data: req };
    }

    if (action === 'approve') {
      requireTenantMembership(config, user, tenantId!, 'purchases.approve_requisition');
      if (req.status !== 'pending_approval') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only pending requisitions can be approved.');
      }
      req.status = 'approved';
      req.approvedByName = user.fullName;
      req.approvedAt = nowIso;
      req.updatedAt = nowIso;
      req.activityHistory.unshift({
        id: `act-${Date.now()}`,
        action: 'Approved',
        actorName: user.fullName,
        details: 'Approved requisition for purchase order conversion.',
        createdAt: nowIso,
      });
      return { matched: true, data: req };
    }

    if (action === 'reject') {
      requireTenantMembership(config, user, tenantId!, 'purchases.approve_requisition');
      if (req.status !== 'pending_approval') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only pending requisitions can be rejected.');
      }
      const body = parseBody<{ reason?: string }>(config.data);
      req.status = 'rejected';
      req.rejectionReason = body.reason?.trim() || 'Rejected during review.';
      req.updatedAt = nowIso;
      req.activityHistory.unshift({
        id: `act-${Date.now()}`,
        action: 'Rejected',
        actorName: user.fullName,
        details: req.rejectionReason,
        createdAt: nowIso,
      });
      return { matched: true, data: req };
    }

    if (action === 'cancel') {
      requireTenantMembership(config, user, tenantId!, 'purchases.create_requisition');
      if (['converted_to_po', 'rejected', 'cancelled'].includes(req.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Cannot cancel this requisition.');
      }
      req.status = 'cancelled';
      req.updatedAt = nowIso;
      req.activityHistory.unshift({
        id: `act-${Date.now()}`,
        action: 'Cancelled',
        actorName: user.fullName,
        details: 'Requisition cancelled.',
        createdAt: nowIso,
      });
      return { matched: true, data: req };
    }

    if (action === 'comments') {
      requireTenantMembership(config, user, tenantId!, 'purchases.view');
      const body = parseBody<{ message: string; authorRole?: string }>(config.data);
      req.comments.push({
        id: `prc-${Date.now()}`,
        authorName: user.fullName,
        authorRole: body.authorRole ?? 'Team Member',
        message: body.message.trim(),
        createdAt: nowIso,
      });
      req.updatedAt = nowIso;
      return { matched: true, data: req };
    }

    if (action === 'convert-to-po') {
      requireTenantMembership(config, user, tenantId!, 'purchases.create_order');
      if (req.status !== 'approved') {
        throw makeError(
          config,
          400,
          'REQUISITION_NOT_APPROVED',
          'Only approved requisitions can be converted into a purchase order.',
        );
      }
      const body = parseBody<{ supplierId?: string; expectedDeliveryDate?: string }>(config.data ?? {});
      const supplierId =
        body.supplierId ||
        req.items.find((i) => i.preferredSupplierId)?.preferredSupplierId ||
        db.suppliers.find((s) => s.tenantId === tenantId && s.status === 'active')?.id;
      const supplier = db.suppliers.find((s) => s.id === supplierId && s.tenantId === tenantId);
      if (!supplier) {
        throw makeError(config, 400, 'SUPPLIER_REQUIRED', 'Please choose an active supplier to generate PO.');
      }
      const po = buildPurchaseOrderEntity(db, {
        tenantId: tenantId!,
        actorName: user.fullName,
        supplierId: supplier.id,
        destinationWarehouseId: req.requiredWarehouseId,
        expectedDeliveryDate: body.expectedDeliveryDate || req.requiredDate,
        paymentTerms: supplier.financial.paymentTerms,
        requisitionId: req.id,
        requisitionNumber: req.requisitionNumber,
        notes: `Converted from ${req.requisitionNumber}: ${req.reason}`,
        items: req.items.map((item) => {
          const link = db.supplierProducts.find(
            (sp) => sp.tenantId === tenantId && sp.supplierId === supplier.id && sp.productId === item.productId,
          );
          const prod = db.products.find((p) => p.id === item.productId);
          return {
            productId: item.productId,
            supplierProductCode: link?.supplierProductCode,
            orderedQuantity: item.requestedQuantity,
            purchasePrice: link?.purchasePrice ?? item.estimatedUnitCost,
            discountPercent: 0,
            gstRate: prod?.gstRate ?? 18,
          };
        }),
      });
      db.purchaseOrders.unshift(po);
      req.status = 'converted_to_po';
      req.convertedPurchaseOrderId = po.id;
      req.convertedPurchaseOrderNumber = po.poNumber;
      req.updatedAt = nowIso;
      req.activityHistory.unshift({
        id: `act-${Date.now()}`,
        action: 'Converted to Purchase Order',
        actorName: user.fullName,
        details: `Generated draft ${po.poNumber} for ${supplier.name}.`,
        createdAt: nowIso,
      });
      return { matched: true, data: { requisition: req, purchaseOrder: po } };
    }
  }

  // Supplier Quotations
  const sqListMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/quotations\/$/);
  if (sqListMatch) {
    const tenantId = sqListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'purchases.view');
      let list = db.supplierQuotations.filter((q) => q.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (search) {
        list = list.filter(
          (q) =>
            q.quotationNumber.toLowerCase().includes(search) ||
            q.supplierName.toLowerCase().includes(search) ||
            q.items.some((i) => i.productName.toLowerCase().includes(search) || i.sku.toLowerCase().includes(search)),
        );
      }
      if (status && status !== 'all') list = list.filter((q) => q.status === status);
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'purchases.manage_quotations');
      const body = parseBody<CreateSupplierQuotationPayload>(config.data);
      const supplier = db.suppliers.find((s) => s.id === body.supplierId && s.tenantId === tenantId);
      if (!supplier) throw makeError(config, 404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');
      const reqRecord = body.requisitionId
        ? db.requisitions.find((r) => r.id === body.requisitionId && r.tenantId === tenantId)
        : undefined;
      const nowIso = new Date().toISOString();
      const created: SupplierQuotation = {
        id: `sq-${Date.now()}`,
        tenantId,
        quotationNumber: nextDocumentNumber(db.docSequences, tenantId, 'SQ'),
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierGstin: supplier.tax.gstin,
        paymentTerms: body.paymentTerms || supplier.financial.paymentTerms,
        quoteDate: body.quoteDate,
        validUntil: body.validUntil,
        deliveryLeadTimeDays: Math.max(1, Number(body.deliveryLeadTimeDays)),
        status: body.status,
        requisitionId: reqRecord?.id,
        requisitionNumber: reqRecord?.requisitionNumber,
        notes: body.notes?.trim() || undefined,
        items: body.items.map((item, idx) => {
          const product = db.products.find((p) => p.id === item.productId && p.tenantId === tenantId);
          if (!product) throw makeError(config, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
          return {
            id: `sqi-${Date.now()}-${idx}`,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            supplierProductCode: item.supplierProductCode?.trim() || undefined,
            unitName: product.primaryUnitName,
            quotedUnitPrice: Math.max(0.01, Number(item.quotedUnitPrice)),
            gstRate: Number(item.gstRate),
            minOrderQuantity: Math.max(1, Number(item.minOrderQuantity)),
            leadTimeDays: Math.max(1, Number(item.leadTimeDays)),
          };
        }),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.supplierQuotations.unshift(created);
      return { matched: true, data: created };
    }
  }

  const sqActionMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/quotations\/([^/]+)\/([^/]+)\/$/);
  if (sqActionMatch && method === 'POST') {
    const [, tenantId, sqId, action] = sqActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'purchases.manage_quotations');
    const quote = db.supplierQuotations.find((q) => q.id === sqId && q.tenantId === tenantId);
    if (!quote) throw makeError(config, 404, 'QUOTATION_NOT_FOUND', 'Supplier quotation not found.');
    const nowIso = new Date().toISOString();

    if (action === 'accept') {
      if (['rejected', 'expired'].includes(quote.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Cannot accept rejected or expired quotation.');
      }
      quote.status = 'accepted';
      quote.updatedAt = nowIso;
      return { matched: true, data: quote };
    }

    if (action === 'reject') {
      quote.status = 'rejected';
      quote.updatedAt = nowIso;
      return { matched: true, data: quote };
    }

    if (action === 'convert-to-po') {
      requireTenantMembership(config, user, tenantId!, 'purchases.create_order');
      if (['rejected', 'expired'].includes(quote.status) || quote.convertedPurchaseOrderId) {
        throw makeError(
          config,
          400,
          'QUOTATION_INELIGIBLE',
          'Rejected, expired, or already converted quotations cannot generate a new PO.',
        );
      }
      const body = parseBody<{ destinationWarehouseId?: string; expectedDeliveryDate?: string }>(config.data ?? {});
      const whId =
        body.destinationWarehouseId ||
        db.warehouses.find((w) => w.tenantId === tenantId && w.isDefault)?.id ||
        db.warehouses.find((w) => w.tenantId === tenantId)?.id;
      if (!whId) throw makeError(config, 400, 'WAREHOUSE_REQUIRED', 'No active warehouse available.');

      let po: PurchaseOrder;
      try {
        po = buildPurchaseOrderEntity(db, {
          tenantId: tenantId!,
          actorName: user.fullName,
          supplierId: quote.supplierId,
          destinationWarehouseId: whId,
          expectedDeliveryDate: body.expectedDeliveryDate || '2026-12-30',
          paymentTerms: quote.paymentTerms,
          quotationId: quote.id,
          quotationNumber: quote.quotationNumber,
          requisitionId: quote.requisitionId,
          requisitionNumber: quote.requisitionNumber,
          notes: `Converted from Supplier Quotation ${quote.quotationNumber}.`,
          items: quote.items.map((item) => ({
            productId: item.productId,
            supplierProductCode: item.supplierProductCode,
            orderedQuantity: item.minOrderQuantity,
            purchasePrice: item.quotedUnitPrice,
            discountPercent: 0,
            gstRate: item.gstRate,
          })),
        });
      } catch (err) {
        throw makeError(
          config,
          400,
          'PURCHASE_ORDER_VALIDATION_ERROR',
          err instanceof Error ? err.message : 'Invalid purchase order payload.',
        );
      }
      db.purchaseOrders.unshift(po);
      quote.status = 'accepted';
      quote.convertedPurchaseOrderId = po.id;
      quote.convertedPurchaseOrderNumber = po.poNumber;
      quote.updatedAt = nowIso;
      return { matched: true, data: { quotation: quote, purchaseOrder: po } };
    }
  }

  // Purchase Orders List & Create
  const poListMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/orders\/$/);
  if (poListMatch) {
    const tenantId = poListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'purchases.view');
      let list = db.purchaseOrders.filter((p) => p.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const supplierId = (params.supplierId as string | undefined) ?? query.get('supplierId') ?? 'all';
      const warehouseId = (params.warehouseId as string | undefined) ?? query.get('warehouseId') ?? 'all';
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '';
      const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '';

      if (search) {
        list = list.filter(
          (p) =>
            p.poNumber.toLowerCase().includes(search) ||
            p.supplierName.toLowerCase().includes(search) ||
            (p.referenceNumber ?? '').toLowerCase().includes(search),
        );
      }
      if (supplierId && supplierId !== 'all') list = list.filter((p) => p.supplierId === supplierId);
      if (warehouseId && warehouseId !== 'all') {
        list = list.filter((p) => p.destinationWarehouseId === warehouseId);
      }
      if (status && status !== 'all') list = list.filter((p) => p.status === status);
      if (dateFrom) list = list.filter((p) => p.orderDate >= dateFrom);
      if (dateTo) list = list.filter((p) => p.orderDate <= dateTo);

      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const page = Number(params.page ?? query.get('page') ?? 1);
      const pageSize = Number(params.pageSize ?? query.get('pageSize') ?? 10);
      return { matched: true, data: paginateList(list, page, pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'purchases.create_order');
      const body = parseBody<CreatePurchaseOrderPayload>(config.data);
      let po: PurchaseOrder;
      try {
        po = buildPurchaseOrderEntity(db, {
          tenantId,
          actorName: user.fullName,
          ...body,
        });
      } catch (err) {
        throw makeError(
          config,
          400,
          'PURCHASE_ORDER_VALIDATION_ERROR',
          err instanceof Error ? err.message : 'Invalid purchase order payload.',
        );
      }
      db.purchaseOrders.unshift(po);
      return { matched: true, data: po };
    }
  }

  // Purchase Order Detail & Update
  const poDetailMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/orders\/([^/]+)\/$/);
  if (poDetailMatch) {
    const [, tenantId, poId] = poDetailMatch;
    const user = requireAuthUser(config);
    const po = db.purchaseOrders.find((p) => p.id === poId && p.tenantId === tenantId);
    if (!po) throw makeError(config, 404, 'PO_NOT_FOUND', 'Purchase order not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'purchases.view');
      const linkedGrns = db.grns.filter((g) => g.tenantId === tenantId && g.purchaseOrderId === po.id);
      const linkedBills = db.purchaseBills.filter((b) => b.tenantId === tenantId && b.purchaseOrderId === po.id);
      return { matched: true, data: { order: po, grns: linkedGrns, bills: linkedBills } };
    }

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'purchases.create_order');
      if (['fully_received', 'closed', 'cancelled', 'partially_received'].includes(po.status)) {
        throw makeError(
          config,
          400,
          'PO_LOCKED',
          'Partially received, fully received, closed, or cancelled purchase orders cannot be edited.',
        );
      }
      const body = parseBody<CreatePurchaseOrderPayload>(config.data);
      let rebuilt: PurchaseOrder;
      try {
        rebuilt = buildPurchaseOrderEntity(db, {
          tenantId: tenantId!,
          actorName: user.fullName,
          ...body,
          existingPoNumber: po.poNumber,
        });
      } catch (err) {
        throw makeError(
          config,
          400,
          'PURCHASE_ORDER_VALIDATION_ERROR',
          err instanceof Error ? err.message : 'Invalid purchase order payload.',
        );
      }
      Object.assign(po, {
        ...rebuilt,
        id: po.id,
        poNumber: po.poNumber,
        createdAt: po.createdAt,
        createdByName: po.createdByName,
        activityHistory: [
          {
            id: `poa-${Date.now()}`,
            action: 'Order Updated',
            actorName: user.fullName,
            details: 'Updated purchase order lines and delivery terms.',
            createdAt: new Date().toISOString(),
          },
          ...po.activityHistory,
        ],
      });
      return { matched: true, data: po };
    }
  }

  // Purchase Order Lifecycle Actions
  const poActionMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/orders\/([^/]+)\/([^/]+)\/$/);
  if (poActionMatch && method === 'POST') {
    const [, tenantId, poId, action] = poActionMatch;
    const user = requireAuthUser(config);
    const po = db.purchaseOrders.find((p) => p.id === poId && p.tenantId === tenantId);
    if (!po) throw makeError(config, 404, 'PO_NOT_FOUND', 'Purchase order not found.');
    const nowIso = new Date().toISOString();

    if (action === 'submit') {
      requireTenantMembership(config, user, tenantId!, 'purchases.create_order');
      if (po.status !== 'draft') throw makeError(config, 400, 'INVALID_TRANSITION', 'PO must be draft.');
      po.status = 'pending_approval';
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Submitted for Approval',
        actorName: user.fullName,
        details: 'Submitted purchase order for approval.',
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }

    if (action === 'approve') {
      requireTenantMembership(config, user, tenantId!, 'purchases.approve_order');
      if (!['draft', 'pending_approval'].includes(po.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'PO cannot be approved from its current status.');
      }
      po.status = 'approved';
      po.approvedByName = user.fullName;
      po.approvedAt = nowIso;
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Approved',
        actorName: user.fullName,
        details: 'Purchase order approved; ready to dispatch to supplier.',
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }

    if (action === 'reject') {
      requireTenantMembership(config, user, tenantId!, 'purchases.approve_order');
      if (po.status !== 'pending_approval') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only pending orders can be rejected.');
      }
      const body = parseBody<{ reason?: string }>(config.data ?? {});
      po.status = 'cancelled';
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Rejected',
        actorName: user.fullName,
        details: body.reason?.trim() || 'Purchase order rejected during approval.',
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }

    if (action === 'send') {
      requireTenantMembership(config, user, tenantId!, 'purchases.send_order');
      if (po.status !== 'approved') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only approved orders can be sent to supplier.');
      }
      po.status = 'sent_to_supplier';
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Sent to Supplier',
        actorName: user.fullName,
        details: `Mock PO PDF transmitted to ${po.supplierEmail}.`,
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }

    if (action === 'confirm') {
      requireTenantMembership(config, user, tenantId!, 'purchases.send_order');
      if (!['approved', 'sent_to_supplier'].includes(po.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Order must be approved or sent before confirmation.');
      }
      po.status = 'confirmed';
      po.supplierConfirmedAt = nowIso;
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Supplier Confirmed',
        actorName: user.fullName,
        details: `Supplier ${po.supplierName} confirmed delivery commitments.`,
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }

    if (action === 'update-delivery-date') {
      requireTenantMembership(config, user, tenantId!, 'purchases.send_order');
      if (['fully_received', 'closed', 'cancelled'].includes(po.status)) {
        throw makeError(config, 400, 'PO_LOCKED', 'Cannot update delivery date on completed/cancelled PO.');
      }
      const body = parseBody<{ expectedDeliveryDate: string }>(config.data);
      po.expectedDeliveryDate = body.expectedDeliveryDate;
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Delivery Schedule Updated',
        actorName: user.fullName,
        details: `Updated ETA to ${body.expectedDeliveryDate}.`,
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }

    if (action === 'cancel') {
      requireTenantMembership(config, user, tenantId!, 'purchases.approve_order');
      if (po.totalReceivedQuantity > 0 || ['partially_received', 'fully_received', 'closed', 'cancelled'].includes(po.status)) {
        throw makeError(
          config,
          400,
          'CANNOT_CANCEL_RECEIVED_PO',
          'Cannot cancel a purchase order that already has goods received.',
        );
      }
      po.status = 'cancelled';
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: 'Cancelled',
        actorName: user.fullName,
        details: 'Purchase order cancelled.',
        createdAt: nowIso,
      });
      return { matched: true, data: po };
    }
  }

  // Goods Receiving (GRN)
  const grnListMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/grns\/$/);
  if (grnListMatch) {
    const tenantId = grnListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'purchases.view');
      let list = db.grns.filter((g) => g.tenantId === tenantId);
      const poId = (params.purchaseOrderId as string | undefined) ?? query.get('purchaseOrderId') ?? '';
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      if (poId) list = list.filter((g) => g.purchaseOrderId === poId);
      if (search) {
        list = list.filter(
          (g) =>
            g.grnNumber.toLowerCase().includes(search) ||
            g.poNumber.toLowerCase().includes(search) ||
            g.supplierName.toLowerCase().includes(search),
        );
      }
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'purchases.receive_goods');
      const body = parseBody<CreateGrnPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:grn:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      const po = db.purchaseOrders.find((p) => p.id === body.purchaseOrderId && p.tenantId === tenantId);
      if (!po) throw makeError(config, 404, 'PO_NOT_FOUND', 'Purchase order not found.');

      if (!['approved', 'sent_to_supplier', 'confirmed', 'partially_received'].includes(po.status)) {
        throw makeError(
          config,
          400,
          'PO_NOT_ELIGIBLE_FOR_GRN',
          `Purchase order ${po.poNumber} in status "${po.status}" cannot receive goods.`,
        );
      }

      if (body.idempotencyKey && db.grns.some((g) => g.notes?.includes(`[key:${body.idempotencyKey}]`))) {
        throw makeError(config, 409, 'DUPLICATE_GRN_POST', 'This GRN submission was already posted.');
      }

      const grnItems: GoodsReceiptItem[] = [];
      let totalAccepted = 0;
      let totalRejected = 0;

      for (const line of body.items) {
        const poItem = po.items.find((i) => i.id === line.poItemId);
        if (!poItem) throw makeError(config, 404, 'PO_ITEM_NOT_FOUND', 'PO item line not found.');
        const accepted = Math.max(0, Number(line.acceptedQuantity));
        const rejected = Math.max(0, Number(line.rejectedQuantity));
        const received = Math.max(0, Number(line.receivedQuantity));

        if (accepted + rejected !== received) {
          throw makeError(
            config,
            400,
            'GRN_QUANTITY_MISMATCH',
            `${poItem.productName}: accepted (${accepted}) + rejected (${rejected}) must equal received (${received}).`,
          );
        }
        const pendingQty = poItem.orderedQuantity - poItem.receivedQuantity;
        if (accepted > pendingQty) {
          throw makeError(
            config,
            400,
            'OVER_RECEIPT_NOT_ALLOWED',
            `${poItem.productName}: cannot accept ${accepted} units; only ${pendingQty} remaining on PO.`,
          );
        }
        if (received === 0) continue;

        let locPath: string | undefined;
        if (line.storageLocationId) {
          const loc = db.storageLocations.find(
            (l) => l.id === line.storageLocationId && l.warehouseId === po.destinationWarehouseId,
          );
          if (!loc) {
            throw makeError(
              config,
              400,
              'INVALID_STORAGE_LOCATION',
              'Storage location must belong to the destination warehouse.',
            );
          }
          locPath = loc.fullPath;
        }

        const effectiveCost =
          poItem.orderedQuantity > 0
            ? roundMoney(poItem.taxableValue / poItem.orderedQuantity)
            : poItem.purchasePrice;

        grnItems.push({
          id: `grni-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          poItemId: poItem.id,
          productId: poItem.productId,
          productName: poItem.productName,
          sku: poItem.sku,
          variantId: poItem.variantId ?? null,
          variantName: poItem.variantName,
          unitName: poItem.unitName,
          orderedQuantity: poItem.orderedQuantity,
          previouslyReceivedQuantity: poItem.receivedQuantity,
          receivedQuantity: received,
          acceptedQuantity: accepted,
          rejectedQuantity: rejected,
          storageLocationId: line.storageLocationId ?? null,
          storageLocationPath: locPath,
          batchNumber: line.batchNumber?.trim() || undefined,
          expiryDate: line.expiryDate || undefined,
          unitCost: effectiveCost,
          rejectionReason: line.rejectionReason?.trim() || undefined,
        });

        totalAccepted += accepted;
        totalRejected += rejected;
      }

      if (grnItems.length === 0) {
        throw makeError(config, 400, 'ZERO_RECEIPT', 'Enter received quantities for at least one line.');
      }

      const nowIso = new Date().toISOString();
      try {
        assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId, body.receivedDate || nowIso.slice(0, 10)));
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }

      const grnNumber = nextDocumentNumber(db.docSequences, tenantId, 'GRN');
      const createdGrn: GoodsReceiptNote = {
        id: `grn-${Date.now()}`,
        tenantId,
        grnNumber,
        purchaseOrderId: po.id,
        poNumber: po.poNumber,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        warehouseId: po.destinationWarehouseId,
        warehouseName: po.destinationWarehouseName,
        receivedDate: body.receivedDate,
        receivedByName: user.fullName,
        status: 'posted',
        stockPosted: true,
        stockPostedAt: nowIso,
        totalAcceptedQuantity: totalAccepted,
        totalRejectedQuantity: totalRejected,
        items: grnItems,
        notes: body.idempotencyKey
          ? `${body.notes?.trim() ?? ''} [key:${body.idempotencyKey}]`.trim()
          : body.notes?.trim() || undefined,
        createdAt: nowIso,
      };

      // Update WAC layers before incrementing inventory quantities
      updateWacOnGrnReceipt(
        db,
        tenantId,
        grnItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          acceptedQuantity: i.acceptedQuantity,
          unitCost: i.unitCost,
        })),
      );

      // Atomically update inventory, movements, batches & PO received quantities
      postGrnReceiptToInventory(db, {
        tenantId,
        grnNumber,
        poNumber: po.poNumber,
        supplierId: po.supplierId,
        warehouseId: po.destinationWarehouseId,
        actorName: user.fullName,
        items: grnItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          acceptedQuantity: i.acceptedQuantity,
          rejectedQuantity: i.rejectedQuantity,
          storageLocationId: i.storageLocationId,
          batchNumber: i.batchNumber,
          expiryDate: i.expiryDate,
        })),
      });

      for (const item of grnItems) {
        const poItem = po.items.find((i) => i.id === item.poItemId);
        if (poItem) {
          poItem.receivedQuantity += item.acceptedQuantity;
          poItem.rejectedQuantity += item.rejectedQuantity;
        }
      }
      po.totalReceivedQuantity = po.items.reduce((sum, i) => sum + i.receivedQuantity, 0);
      po.status = po.items.every((i) => i.receivedQuantity >= i.orderedQuantity)
        ? 'fully_received'
        : 'partially_received';
      po.updatedAt = nowIso;
      po.activityHistory.unshift({
        id: `poa-${Date.now()}`,
        action: `GRN Posted (${grnNumber})`,
        actorName: user.fullName,
        details: `Accepted ${totalAccepted} unit(s)${totalRejected > 0 ? `, rejected ${totalRejected}` : ''} into ${po.destinationWarehouseName}.`,
        createdAt: nowIso,
      });

      db.grns.unshift(createdGrn);
      postGrnReceiptJournal(db, tenantId, createdGrn, user.fullName);
      emitDomainEvent(db, {
        tenantId,
        eventType: 'grn.completed',
        entityType: 'grn',
        entityId: createdGrn.id,
        entityNumber: createdGrn.grnNumber,
        actorUserId: user.id,
        actorName: user.fullName,
        dedupeKey: 'posted',
        payload: {
          poId: createdGrn.purchaseOrderId,
          poNumber: createdGrn.poNumber,
          supplierId: createdGrn.supplierId,
          supplierName: createdGrn.supplierName,
          acceptedQuantity: createdGrn.totalAcceptedQuantity,
          summary: `${createdGrn.grnNumber} accepted ${createdGrn.totalAcceptedQuantity} unit(s) from ${createdGrn.supplierName} for PO ${createdGrn.poNumber}.`,
        },
        nowIso,
      });
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:grn:${body.idempotencyKey}`] = createdGrn;
      }
      return { matched: true, data: createdGrn };
    }
  }

  return { matched: false };
}

function buildPurchaseOrderEntity(
  db: ReturnType<typeof getMockDb>,
  params: {
    tenantId: string;
    actorName: string;
    supplierId: string;
    destinationWarehouseId: string;
    expectedDeliveryDate: string;
    paymentTerms: string;
    shippingMethod?: string;
    deliveryInstructions?: string;
    pricingMode?: 'tax_exclusive' | 'tax_inclusive';
    orderDiscount?: number;
    additionalCharges?: number;
    requisitionId?: string;
    requisitionNumber?: string;
    quotationId?: string;
    quotationNumber?: string;
    referenceNumber?: string;
    notes?: string;
    termsAndConditions?: string;
    submitForApproval?: boolean;
    existingPoNumber?: string;
    items: CreatePurchaseOrderPayload['items'];
  },
): PurchaseOrder {
  const supplier = db.suppliers.find(
    (s) => s.id === params.supplierId && s.tenantId === params.tenantId,
  );
  const warehouse = db.warehouses.find(
    (w) => w.id === params.destinationWarehouseId && w.tenantId === params.tenantId,
  );
  if (!supplier || !warehouse) {
    throw new Error('Valid supplier and destination warehouse are required.');
  }
  if (!params.items || params.items.length === 0) {
    throw new Error('At least one product item is required.');
  }

  const lineInputs = params.items.map((item) => {
    const product = db.products.find(
      (p) => p.id === item.productId && p.tenantId === params.tenantId,
    );
    if (!product || product.status !== 'active') {
      throw new Error(`Product ${product?.name ?? item.productId} is inactive or missing.`);
    }
    return {
      product,
      variant: item.variantId ? product.variants.find((v) => v.id === item.variantId) : undefined,
      raw: item,
    };
  });

  const gstSummary = calculateGstDocumentSummary({
    sourceState: supplier.address.state,
    placeOfSupplyState: warehouse.address.state,
    pricingMode: params.pricingMode ?? 'tax_exclusive',
    orderDiscountAmount: params.orderDiscount ?? 0,
    additionalCharges: params.additionalCharges ?? 0,
    lines: lineInputs.map(({ raw }) => ({
      quantity: Number(raw.orderedQuantity),
      unitPrice: Number(raw.purchasePrice),
      discountPercent: Number(raw.discountPercent || 0),
      gstRate: Number(raw.gstRate || 0),
      hsnCode: raw.hsnCode,
    })),
  });

  const poItems: PurchaseOrderItem[] = lineInputs.map(({ product, variant, raw }, idx) => {
    const calc = gstSummary.lines[idx]!;
    return {
      id: `poi-${Date.now()}-${idx}`,
      productId: product.id,
      productName: product.name,
      sku: variant?.sku ?? product.sku,
      hsnCode: raw.hsnCode,
      variantId: variant?.id ?? null,
      variantName: variant?.name,
      supplierProductCode: raw.supplierProductCode?.trim() || undefined,
      unitName: product.primaryUnitName,
      orderedQuantity: Math.max(1, Number(raw.orderedQuantity)),
      receivedQuantity: 0,
      rejectedQuantity: 0,
      purchasePrice: Number(raw.purchasePrice),
      discountPercent: Number(raw.discountPercent || 0),
      gstRate: Number(raw.gstRate || 0),
      taxableValue: calc.taxableValue,
      cgstAmount: calc.cgstAmount,
      sgstAmount: calc.sgstAmount,
      igstAmount: calc.igstAmount,
      lineTotal: calc.lineTotal,
    };
  });

  const nowIso = new Date().toISOString();
  return {
    id: `po-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    tenantId: params.tenantId,
    poNumber: params.existingPoNumber || nextDocumentNumber(db.docSequences, params.tenantId, 'PO'),
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierContact: supplier.contactPerson,
    supplierEmail: supplier.email,
    supplierPhone: supplier.phone,
    supplierAddress: supplier.address,
    supplierGstin: supplier.tax.gstin,
    paymentTerms: params.paymentTerms || supplier.financial.paymentTerms,
    destinationWarehouseId: warehouse.id,
    destinationWarehouseName: warehouse.name,
    deliveryAddress: warehouse.address,
    orderDate: nowIso.slice(0, 10),
    expectedDeliveryDate: params.expectedDeliveryDate,
    shippingMethod: params.shippingMethod?.trim() || undefined,
    deliveryInstructions: params.deliveryInstructions?.trim() || undefined,
    supplyType: gstSummary.supplyType,
    pricingMode: gstSummary.pricingMode,
    items: poItems,
    subtotal: gstSummary.subtotalGross,
    itemDiscounts: gstSummary.itemDiscountTotal,
    orderDiscount: gstSummary.orderDiscountAmount,
    additionalCharges: gstSummary.additionalCharges,
    taxableValue: gstSummary.taxableValue,
    cgstTotal: gstSummary.cgstTotal,
    sgstTotal: gstSummary.sgstTotal,
    igstTotal: gstSummary.igstTotal,
    roundOff: gstSummary.roundOff,
    grandTotal: gstSummary.grandTotal,
    totalOrderedQuantity: poItems.reduce((sum, i) => sum + i.orderedQuantity, 0),
    totalReceivedQuantity: 0,
    status: params.submitForApproval ? 'pending_approval' : 'draft',
    requisitionId: params.requisitionId,
    requisitionNumber: params.requisitionNumber,
    quotationId: params.quotationId,
    quotationNumber: params.quotationNumber,
    referenceNumber: params.referenceNumber?.trim() || undefined,
    notes: params.notes?.trim() || undefined,
    termsAndConditions: params.termsAndConditions?.trim() || undefined,
    attachments: [],
    createdByName: params.actorName,
    activityHistory: [
      {
        id: `poa-${Date.now()}`,
        action: params.submitForApproval ? 'Submitted for Approval' : 'Draft Created',
        actorName: params.actorName,
        details: `Created PO for ${supplier.name} (${poItems.length} item lines).`,
        createdAt: nowIso,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
export type { PurchaseBill };
