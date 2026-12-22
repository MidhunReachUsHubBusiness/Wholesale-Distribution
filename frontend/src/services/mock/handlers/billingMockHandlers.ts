import type {
  CreatePurchaseBillPayload,
  CreateSalesInvoicePayload,
  InvoiceLineItem,
  PurchaseBill,
  PurchaseBillItem,
  RecordPaymentPayload,
  SalesInvoice,
} from '@/features/billing/types/billing';
import { hasAnyPermission, type PermissionCode } from '@/lib/permissions';
import { calculateGstDocumentSummary, roundMoney } from '@/utils/gst';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  AccountingDomainError,
  assertPeriodAllowsPosting,
  fromMinorUnits,
  postPaymentJournal,
  postPurchaseBillJournal,
  postSalesInvoiceJournal,
  resolvePeriodForDate,
  reversePostedJournal,
  syncPartySubledgerBalances,
  toMinorUnits,
} from '../phase4PostingEngine';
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

export function handleBillingMockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // Sales Invoices List & Create
  const invListMatch = path.match(/^\/tenants\/([^/]+)\/billing\/invoices\/$/);
  if (invListMatch) {
    const tenantId = invListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'sales.view');
      let list = db.salesInvoices.filter((i) => i.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const customerId = (params.customerId as string | undefined) ?? query.get('customerId') ?? 'all';

      if (search) {
        list = list.filter(
          (i) =>
            i.invoiceNumber.toLowerCase().includes(search) ||
            i.orderNumber.toLowerCase().includes(search) ||
            i.customerName.toLowerCase().includes(search),
        );
      }
      if (status && status !== 'all') list = list.filter((i) => i.status === status);
      if (customerId && customerId !== 'all') list = list.filter((i) => i.customerId === customerId);

      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const page = Number(params.page ?? query.get('page') ?? 1);
      const pageSize = Number(params.pageSize ?? query.get('pageSize') ?? 10);
      return { matched: true, data: paginateList(list, page, pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'sales.manage_invoices');
      const body = parseBody<CreateSalesInvoicePayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:invoice_create:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      const so = db.salesOrders.find((o) => o.id === body.salesOrderId && o.tenantId === tenantId);
      if (!so) throw makeError(config, 404, 'ORDER_NOT_FOUND', 'Sales order not found.');
      if (so.isReplacementOrder) {
        throw makeError(
          config,
          400,
          'REPLACEMENT_NOT_BILLABLE',
          'Zero-dollar replacement orders are covered under Warranty/Replacement Expense and cannot be billed as revenue invoices.',
        );
      }
      if (['draft', 'pending_approval', 'cancelled'].includes(so.status)) {
        throw makeError(
          config,
          400,
          'ORDER_NOT_INVOICEABLE',
          'Only confirmed/fulfilled sales orders can generate invoices.',
        );
      }

      const selectedLines = body.items
        .map((reqLine) => {
          const soItem = so.items.find((i) => i.id === reqLine.salesOrderItemId);
          if (!soItem) throw makeError(config, 404, 'ORDER_LINE_NOT_FOUND', 'Order item line not found.');
          const qty = Math.max(0, Number(reqLine.quantity));
          if (qty === 0) return null;
          const remainingInvoiceable = soItem.quantity - soItem.invoicedQuantity;
          if (qty > remainingInvoiceable) {
            throw makeError(
              config,
              400,
              'DUPLICATE_INVOICE_QTY',
              `${soItem.productName}: cannot invoice ${qty}; only ${remainingInvoiceable} un-invoiced unit(s) remain.`,
            );
          }
          return { soItem, qty };
        })
        .filter((x): x is { soItem: (typeof so.items)[number]; qty: number } => Boolean(x));

      if (selectedLines.length === 0) {
        throw makeError(config, 400, 'ZERO_INVOICE_QTY', 'Select at least one un-invoiced item quantity.');
      }

      const nowIso = new Date().toISOString();
      const targetInvDate = body.invoiceDate || nowIso.slice(0, 10);
      if (body.issueImmediately) {
        try {
          assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId, targetInvDate));
        } catch (err) {
          if (err instanceof AccountingDomainError) {
            throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
          }
          throw err;
        }
      }

      const warehouse = db.warehouses.find((w) => w.id === so.warehouseId && w.tenantId === tenantId);
      const selectedTotalQty = selectedLines.reduce((sum, { qty }) => sum + qty, 0);
      const priorInvoices = db.salesInvoices.filter(
        (i) => i.salesOrderId === so.id && i.status !== 'cancelled',
      );
      const priorOrderDiscountMinor = priorInvoices.reduce((acc, inv) => {
        const lineDiscounts = inv.items.reduce((s, li) => s + toMinorUnits(li.discountAmount), 0);
        return acc + Math.max(0, toMinorUnits(inv.discountTotal) - lineDiscounts);
      }, 0);
      const priorChargesMinor = priorInvoices.reduce(
        (acc, inv) => acc + toMinorUnits(inv.additionalCharges),
        0,
      );
      const remOrderDiscountMinor = Math.max(0, toMinorUnits(so.orderDiscount) - priorOrderDiscountMinor);
      const remChargesMinor = Math.max(0, toMinorUnits(so.additionalCharges) - priorChargesMinor);
      const totalUninvoicedBefore = so.items.reduce(
        (sum, i) => sum + (i.quantity - i.invoicedQuantity),
        0,
      );
      const isFinalOrFull = selectedTotalQty >= totalUninvoicedBefore;
      const shareRatio = so.totalQuantity > 0 ? Math.min(1, selectedTotalQty / so.totalQuantity) : 1;
      const appliedOrderDiscount = isFinalOrFull
        ? fromMinorUnits(remOrderDiscountMinor)
        : Math.min(fromMinorUnits(remOrderDiscountMinor), roundMoney(so.orderDiscount * shareRatio));
      const appliedAdditionalCharges = isFinalOrFull
        ? fromMinorUnits(remChargesMinor)
        : Math.min(fromMinorUnits(remChargesMinor), roundMoney(so.additionalCharges * shareRatio));

      const gstSummary = calculateGstDocumentSummary({
        sourceState: warehouse?.address.state,
        placeOfSupplyState: so.shippingAddress.state || so.billingAddress.state,
        pricingMode: so.pricingMode,
        orderDiscountAmount: appliedOrderDiscount,
        additionalCharges: appliedAdditionalCharges,
        lines: selectedLines.map(({ soItem, qty }) => ({
          quantity: qty,
          unitPrice: soItem.unitPrice,
          discountPercent: soItem.discountPercent,
          gstRate: soItem.gstRate,
          hsnCode: soItem.hsnCode,
        })),
      });

      const tenantObj = db.tenants.find((t) => t.id === tenantId);
      const regime = tenantObj?.registration.taxRegistrationType ?? 'Regular GST';
      if (regime !== 'Regular GST' && gstSummary.taxTotal > 0) {
        throw makeError(
          config,
          400,
          'TAX_REGIME_GST_DISALLOWED',
          `Tenant registration "${regime}" cannot charge Indian GST (${gstSummary.taxTotal}) on sales invoices.`,
        );
      }

      const invItems: InvoiceLineItem[] = selectedLines.map(({ soItem, qty }, idx) => {
        const calc = gstSummary.lines[idx]!;
        soItem.invoicedQuantity += qty;
        return {
          id: `invi-${Date.now()}-${idx}`,
          salesOrderItemId: soItem.id,
          productId: soItem.productId,
          productName: soItem.productName,
          sku: soItem.sku,
          hsnCode: soItem.hsnCode,
          variantId: soItem.variantId ?? null,
          variantName: soItem.variantName,
          unitName: soItem.unitName,
          quantity: qty,
          unitPrice: soItem.unitPrice,
          discountAmount: calc.discountAmount,
          taxableValue: calc.taxableValue,
          gstRate: soItem.gstRate,
          cgstAmount: calc.cgstAmount,
          sgstAmount: calc.sgstAmount,
          igstAmount: calc.igstAmount,
          lineTotal: calc.lineTotal,
        };
      });

      so.invoicedQuantity = so.items.reduce((sum, i) => sum + i.invoicedQuantity, 0);
      const dispatch = body.dispatchId
        ? db.dispatches.find((d) => d.id === body.dispatchId && d.salesOrderId === so.id)
        : undefined;

      const invNumber = nextDocumentNumber(db.docSequences, tenantId, 'INV');
      const created: SalesInvoice = {
        id: `inv-${Date.now()}`,
        tenantId,
        invoiceNumber: invNumber,
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        dispatchId: dispatch?.id,
        shipmentNumber: dispatch?.shipmentNumber,
        customerId: so.customerId,
        customerName: so.customerName,
        customerGstin: so.customerGstin,
        billingAddress: so.billingAddress,
        shippingAddress: so.shippingAddress,
        placeOfSupplyState: so.shippingAddress.state || so.billingAddress.state,
        supplyType: gstSummary.supplyType,
        pricingMode: gstSummary.pricingMode,
        invoiceDate: targetInvDate,
        dueDate: body.dueDate || nowIso.slice(0, 10),
        items: invItems,
        subtotal: gstSummary.subtotalGross,
        discountTotal: roundMoney(gstSummary.itemDiscountTotal + gstSummary.orderDiscountAmount),
        additionalCharges: gstSummary.additionalCharges,
        taxableValue: gstSummary.taxableValue,
        cgstTotal: gstSummary.cgstTotal,
        sgstTotal: gstSummary.sgstTotal,
        igstTotal: gstSummary.igstTotal,
        roundOff: gstSummary.roundOff,
        grandTotal: gstSummary.grandTotal,
        paidAmount: 0,
        creditedAmount: 0,
        outstandingAmount: gstSummary.grandTotal,
        status: body.issueImmediately ? 'issued' : 'draft',
        notes: body.notes?.trim() || undefined,
        createdByName: user.fullName,
        issuedAt: body.issueImmediately ? nowIso : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (dispatch) {
        dispatch.invoiceId = created.id;
        dispatch.invoiceNumber = created.invoiceNumber;
        dispatch.invoiceStatus = created.status;
      }

      so.timeline.push({
        id: `tl-${Date.now()}`,
        type: 'invoiced',
        label: body.issueImmediately ? 'Invoice Issued' : 'Draft Invoice Created',
        actorName: user.fullName,
        details: `Generated Tax Invoice ${invNumber} for ${invItems.reduce((s, i) => s + i.quantity, 0)} unit(s).`,
        timestamp: nowIso,
      });
      so.updatedAt = nowIso;

      try {
        if (body.issueImmediately) {
          postSalesInvoiceJournal(db, tenantId, created, user.fullName);
        }
      } catch (err) {
        for (const item of created.items) {
          const si = so.items.find((x) => x.id === item.salesOrderItemId);
          if (si) si.invoicedQuantity = Math.max(0, si.invoicedQuantity - item.quantity);
        }
        so.invoicedQuantity = so.items.reduce((sum, i) => sum + i.invoicedQuantity, 0);
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }

      db.salesInvoices.unshift(created);
      if (body.issueImmediately) {
        syncPartySubledgerBalances(db, tenantId);
      }
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:invoice_create:${body.idempotencyKey}`] = created;
      }
      return { matched: true, data: created };
    }
  }

  // Invoice Detail
  const invDetailMatch = path.match(/^\/tenants\/([^/]+)\/billing\/invoices\/([^/]+)\/$/);
  if (invDetailMatch && method === 'GET') {
    const [, tenantId, invId] = invDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'sales.view');
    const invoice = db.salesInvoices.find((i) => i.id === invId && i.tenantId === tenantId);
    if (!invoice) throw makeError(config, 404, 'INVOICE_NOT_FOUND', 'Sales invoice not found.');
    const payments = db.payments.filter(
      (p) => p.tenantId === tenantId && p.direction === 'inbound_customer' && p.documentId === invoice.id,
    );
    const creditNotes = db.creditNotes.filter(
      (cn) => cn.tenantId === tenantId && cn.invoiceId === invoice.id,
    );
    return { matched: true, data: { invoice, payments, creditNotes } };
  }

  // Invoice Actions: issue, cancel, payments
  const invActionMatch = path.match(/^\/tenants\/([^/]+)\/billing\/invoices\/([^/]+)\/([^/]+)\/$/);
  if (invActionMatch && method === 'POST') {
    const [, tenantId, invId, action] = invActionMatch;
    const user = requireAuthUser(config);
    const invoice = db.salesInvoices.find((i) => i.id === invId && i.tenantId === tenantId);
    if (!invoice) throw makeError(config, 404, 'INVOICE_NOT_FOUND', 'Sales invoice not found.');
    const nowIso = new Date().toISOString();

    if (action === 'issue') {
      requireTenantMembership(config, user, tenantId!, 'sales.manage_invoices');
      const body = parseBody<{ idempotencyKey?: string }>(config.data ?? {});
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:invoice_issue:${invId}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (invoice.status !== 'draft') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only draft invoices can be issued.');
      }
      try {
        assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, invoice.invoiceDate));
        invoice.status = 'issued';
        invoice.issuedAt = nowIso;
        invoice.updatedAt = nowIso;
        postSalesInvoiceJournal(db, tenantId!, invoice, user.fullName);
        syncPartySubledgerBalances(db, tenantId!);
        if (body.idempotencyKey) {
          db.processedIdempotencyKeys[`${tenantId}:invoice_issue:${invId}:${body.idempotencyKey}`] = invoice;
        }
        return { matched: true, data: invoice };
      } catch (err) {
        invoice.status = 'draft';
        invoice.issuedAt = undefined;
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
    }

    if (action === 'cancel') {
      requireTenantMembership(config, user, tenantId!, 'sales.manage_invoices');
      if (invoice.paidAmount > 0 || invoice.creditedAmount > 0 || invoice.status === 'cancelled') {
        throw makeError(
          config,
          400,
          'CANNOT_CANCEL_PAID_INVOICE',
          'Invoices with recorded payments or credit notes cannot be cancelled.',
        );
      }
      const existingGl = db.journalEntries.find(
        (j) => j.tenantId === tenantId && j.idempotencyKey === `sales_invoice:${invoice.id}` && j.status === 'posted',
      );
      if (existingGl) {
        try {
          reversePostedJournal(
            db,
            tenantId!,
            existingGl.id,
            user.fullName,
            nowIso.slice(0, 10),
            `Invoice ${invoice.invoiceNumber} cancelled`,
          );
        } catch (err) {
          if (err instanceof AccountingDomainError) {
            throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
          }
          throw err;
        }
      }
      const so = db.salesOrders.find((o) => o.id === invoice.salesOrderId && o.tenantId === tenantId);
      if (so) {
        for (const item of invoice.items) {
          if (item.salesOrderItemId) {
            const soItem = so.items.find((si) => si.id === item.salesOrderItemId);
            if (soItem) {
              soItem.invoicedQuantity = Math.max(0, soItem.invoicedQuantity - item.quantity);
            }
          }
        }
        so.invoicedQuantity = so.items.reduce((sum, i) => sum + i.invoicedQuantity, 0);
      }
      invoice.status = 'cancelled';
      invoice.outstandingAmount = 0;
      invoice.updatedAt = nowIso;
      for (const dsp of db.dispatches) {
        if (dsp.tenantId === tenantId && dsp.invoiceId === invoice.id) {
          dsp.invoiceId = undefined;
          dsp.invoiceNumber = undefined;
          dsp.invoiceStatus = undefined;
        }
      }
      syncPartySubledgerBalances(db, tenantId!);
      return { matched: true, data: invoice };
    }

    if (action === 'payments') {
      requireTenantMembership(config, user, tenantId!, 'sales.record_payments');
      const body = parseBody<RecordPaymentPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:inv_pay:${invId}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (['draft', 'cancelled', 'paid'].includes(invoice.status)) {
        throw makeError(
          config,
          400,
          'INVOICE_NOT_PAYABLE',
          `Cannot record payment against invoice in status "${invoice.status}".`,
        );
      }
      const amount = roundMoney(Number(body.amount));
      if (amount <= 0) {
        throw makeError(config, 400, 'INVALID_PAYMENT_AMOUNT', 'Payment amount must be greater than zero.');
      }
      if (amount > roundMoney(invoice.outstandingAmount)) {
        throw makeError(
          config,
          400,
          'OVERPAYMENT_BLOCKED',
          `Payment (${amount}) exceeds outstanding balance (${invoice.outstandingAmount}).`,
        );
      }

      if (body.paymentAccountId) {
        const validAcc = db.cashBankAccounts.find(
          (b) => b.id === body.paymentAccountId && b.tenantId === tenantId && b.status === 'active',
        );
        if (!validAcc) {
          throw makeError(
            config,
            400,
            'INVALID_PAYMENT_ACCOUNT',
            'Selected cash/bank account does not belong to the active business or is inactive.',
          );
        }
      }

      const payDate = body.paymentDate || nowIso.slice(0, 10);
      try {
        assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, payDate));
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }

      const payment = {
        id: `pay-${Date.now()}`,
        tenantId: tenantId!,
        paymentReference:
          body.paymentReference?.trim() || nextDocumentNumber(db.docSequences, tenantId!, 'PAY'),
        direction: 'inbound_customer' as const,
        documentId: invoice.id,
        documentNumber: invoice.invoiceNumber,
        partyId: invoice.customerId,
        partyName: invoice.customerName,
        paymentDate: payDate,
        amount,
        paymentMethod: body.paymentMethod,
        paymentAccountId: body.paymentAccountId,
        notes: body.notes?.trim() || undefined,
        idempotencyKey: body.idempotencyKey,
        recordedByName: user.fullName,
        createdAt: nowIso,
      };
      try {
        postPaymentJournal(db, tenantId!, payment, user.fullName);
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
      db.payments.unshift(payment);

      invoice.paidAmount = roundMoney(invoice.paidAmount + amount);
      invoice.outstandingAmount = Math.max(
        0,
        roundMoney(invoice.grandTotal - invoice.paidAmount - invoice.creditedAmount),
      );
      invoice.status = invoice.outstandingAmount <= 0 ? 'paid' : 'partially_paid';
      invoice.updatedAt = nowIso;
      syncPartySubledgerBalances(db, tenantId!);

      // Sync Sales Order paymentStatus
      const so = db.salesOrders.find((o) => o.id === invoice.salesOrderId && o.tenantId === tenantId);
      if (so) {
        const orderInvoices = db.salesInvoices.filter(
          (i) => i.salesOrderId === so.id && i.status !== 'cancelled',
        );
        const totalInvoicedPaid = orderInvoices.reduce((s, i) => s + i.paidAmount + i.creditedAmount, 0);
        if (totalInvoicedPaid >= so.grandTotal && so.invoicedQuantity >= so.totalQuantity) {
          so.paymentStatus = 'paid';
        } else if (totalInvoicedPaid > 0) {
          so.paymentStatus = 'partially_paid';
        }
        so.updatedAt = nowIso;
      }

      const result = { invoice, payment };
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:inv_pay:${invId}:${body.idempotencyKey}`] = result;
      }
      return { matched: true, data: result };
    }
  }

  // Purchase Bills List & Create (Never updates inventory!)
  const billListMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/bills\/$/);
  if (billListMatch) {
    const tenantId = billListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'purchases.view');
      let list = db.purchaseBills.filter((b) => b.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (search) {
        list = list.filter(
          (b) =>
            b.billNumber.toLowerCase().includes(search) ||
            b.supplierInvoiceNumber.toLowerCase().includes(search) ||
            b.supplierName.toLowerCase().includes(search) ||
            b.poNumber.toLowerCase().includes(search),
        );
      }
      if (status && status !== 'all') list = list.filter((b) => b.status === status);
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'purchases.manage_bills');
      const body = parseBody<CreatePurchaseBillPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:bill_create:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      const po = db.purchaseOrders.find(
        (p) => p.id === body.purchaseOrderId && p.tenantId === tenantId,
      );
      if (!po) throw makeError(config, 404, 'PO_NOT_FOUND', 'Purchase order not found.');
      if (!body.grnIds || body.grnIds.length === 0) {
        throw makeError(config, 400, 'GRN_REQUIRED', 'Select at least one posted GRN to bill.');
      }

      const selectedGrns = body.grnIds.map((id) => {
        const g = db.grns.find(
          (grn) => grn.id === id && grn.tenantId === tenantId && grn.purchaseOrderId === po.id,
        );
        if (!g) throw makeError(config, 404, 'GRN_NOT_FOUND', 'GRN does not match selected PO.');
        return g;
      });

      const alreadyBilled = db.purchaseBills.some(
        (b) =>
          b.tenantId === tenantId &&
          b.status !== 'cancelled' &&
          b.grnIds.some((gId) => body.grnIds.includes(gId)),
      );
      if (alreadyBilled) {
        throw makeError(
          config,
          409,
          'GRN_ALREADY_BILLED',
          'One or more selected GRNs are already linked to an active Purchase Bill.',
        );
      }

      const supplier = db.suppliers.find((s) => s.id === po.supplierId);
      const warehouse = db.warehouses.find((w) => w.id === po.destinationWarehouseId);

      // Build billable items strictly from GRN accepted quantities (does NOT increment stock)
      const billItemInputs = selectedGrns.flatMap((grn) =>
        grn.items
          .filter((i) => i.acceptedQuantity > 0)
          .map((grnItem) => {
            const poItem = po.items.find((pi) => pi.id === grnItem.poItemId);
            return {
              grnItem,
              gstRate: poItem?.gstRate ?? 18,
              hsnCode: poItem?.hsnCode,
            };
          }),
      );

      if (billItemInputs.length === 0) {
        throw makeError(config, 400, 'ZERO_ACCEPTED_QTY', 'Selected GRNs have zero accepted units.');
      }

      const gstSummary = calculateGstDocumentSummary({
        sourceState: supplier?.address.state,
        placeOfSupplyState: warehouse?.address.state,
        additionalCharges: body.additionalCharges ?? 0,
        lines: billItemInputs.map(({ grnItem, gstRate, hsnCode }) => ({
          quantity: grnItem.acceptedQuantity,
          unitPrice: grnItem.unitCost,
          gstRate,
          hsnCode,
        })),
      });

      const billItems: PurchaseBillItem[] = billItemInputs.map(({ grnItem, gstRate, hsnCode }, idx) => {
        const calc = gstSummary.lines[idx]!;
        return {
          id: `pbi-${Date.now()}-${idx}`,
          productId: grnItem.productId,
          productName: grnItem.productName,
          sku: grnItem.sku,
          hsnCode,
          unitName: grnItem.unitName,
          quantity: grnItem.acceptedQuantity,
          unitCost: grnItem.unitCost,
          gstRate,
          taxableValue: calc.taxableValue,
          cgstAmount: calc.cgstAmount,
          sgstAmount: calc.sgstAmount,
          igstAmount: calc.igstAmount,
          lineTotal: calc.lineTotal,
        };
      });

      const nowIso = new Date().toISOString();
      try {
        assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId, body.supplierInvoiceDate));
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
      const created: PurchaseBill = {
        id: `bill-${Date.now()}`,
        tenantId,
        billNumber: nextDocumentNumber(db.docSequences, tenantId, 'BILL'),
        supplierInvoiceNumber: body.supplierInvoiceNumber.trim(),
        supplierInvoiceDate: body.supplierInvoiceDate,
        dueDate: body.dueDate,
        purchaseOrderId: po.id,
        poNumber: po.poNumber,
        grnIds: selectedGrns.map((g) => g.id),
        grnNumbers: selectedGrns.map((g) => g.grnNumber),
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        supplierGstin: po.supplierGstin,
        supplyType: gstSummary.supplyType,
        items: billItems,
        taxableValue: gstSummary.taxableValue,
        additionalCharges: gstSummary.additionalCharges,
        cgstTotal: gstSummary.cgstTotal,
        sgstTotal: gstSummary.sgstTotal,
        igstTotal: gstSummary.igstTotal,
        roundOff: gstSummary.roundOff,
        grandTotal: gstSummary.grandTotal,
        paidAmount: 0,
        debitedAmount: 0,
        outstandingAmount: gstSummary.grandTotal,
        status: 'recorded',
        notes: body.notes?.trim() || undefined,
        attachments: [],
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      try {
        postPurchaseBillJournal(db, tenantId, created, user.fullName);
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
      db.purchaseBills.unshift(created);
      syncPartySubledgerBalances(db, tenantId);
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:bill_create:${body.idempotencyKey}`] = created;
      }
      return { matched: true, data: created };
    }
  }

  // Cancel / Reverse Purchase Bill (only when unpaid & undebited)
  const billCancelMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/bills\/([^/]+)\/cancel\/$/);
  if (billCancelMatch && method === 'POST') {
    const [, tenantId, billId] = billCancelMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'purchases.manage_bills');
    const bill = db.purchaseBills.find((b) => b.id === billId && b.tenantId === tenantId);
    if (!bill) throw makeError(config, 404, 'BILL_NOT_FOUND', 'Purchase bill not found.');
    if (bill.paidAmount > 0 || bill.debitedAmount > 0 || bill.status === 'cancelled') {
      throw makeError(
        config,
        400,
        'CANNOT_CANCEL_PAID_BILL',
        'Purchase bills with recorded payments or debit notes cannot be cancelled.',
      );
    }

    const nowIso = new Date().toISOString();
    const postedJournal = db.journalEntries.find(
      (j) => j.tenantId === tenantId && j.idempotencyKey === `purchase_bill:${bill.id}` && j.status === 'posted',
    );
    if (postedJournal) {
      try {
        reversePostedJournal(
          db,
          tenantId!,
          postedJournal.id,
          user.fullName,
          nowIso.slice(0, 10),
          `Purchase Bill ${bill.billNumber} cancelled`,
        );
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
    }

    bill.status = 'cancelled';
    bill.outstandingAmount = 0;
    bill.updatedAt = nowIso;
    syncPartySubledgerBalances(db, tenantId!);
    return { matched: true, data: bill };
  }

  // Supplier Bill Payments
  const billPayMatch = path.match(/^\/tenants\/([^/]+)\/purchasing\/bills\/([^/]+)\/payments\/$/);
  if (billPayMatch && method === 'POST') {
    const [, tenantId, billId] = billPayMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'purchases.record_payments');
    const bill = db.purchaseBills.find((b) => b.id === billId && b.tenantId === tenantId);
    if (!bill) throw makeError(config, 404, 'BILL_NOT_FOUND', 'Purchase bill not found.');
    const body = parseBody<RecordPaymentPayload>(config.data);
    if (body.idempotencyKey) {
      const cached = db.processedIdempotencyKeys[`${tenantId}:bill_pay:${billId}:${body.idempotencyKey}`];
      if (cached) return { matched: true, data: cached };
    }
    if (['cancelled', 'paid'].includes(bill.status)) {
      throw makeError(config, 400, 'BILL_NOT_PAYABLE', 'Bill is paid or cancelled.');
    }

    const amount = roundMoney(Number(body.amount));
    if (amount <= 0) throw makeError(config, 400, 'INVALID_AMOUNT', 'Payment must exceed zero.');
    if (amount > roundMoney(bill.outstandingAmount)) {
      throw makeError(
        config,
        400,
        'OVERPAYMENT_BLOCKED',
        `Payment (${amount}) exceeds outstanding bill balance (${bill.outstandingAmount}).`,
      );
    }

    if (body.paymentAccountId) {
      const validAcc = db.cashBankAccounts.find(
        (b) => b.id === body.paymentAccountId && b.tenantId === tenantId && b.status === 'active',
      );
      if (!validAcc) {
        throw makeError(
          config,
          400,
          'INVALID_PAYMENT_ACCOUNT',
          'Selected cash/bank account does not belong to the active business or is inactive.',
        );
      }
    }

    const nowIso = new Date().toISOString();
    const payDate = body.paymentDate || nowIso.slice(0, 10);
    try {
      assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, payDate));
    } catch (err) {
      if (err instanceof AccountingDomainError) {
        throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
      }
      throw err;
    }

    const payment = {
      id: `pay-${Date.now()}`,
      tenantId: tenantId!,
      paymentReference:
        body.paymentReference?.trim() || nextDocumentNumber(db.docSequences, tenantId!, 'PAY'),
      direction: 'outbound_supplier' as const,
      documentId: bill.id,
      documentNumber: bill.billNumber,
      partyId: bill.supplierId,
      partyName: bill.supplierName,
      paymentDate: payDate,
      amount,
      paymentMethod: body.paymentMethod,
      paymentAccountId: body.paymentAccountId,
      notes: body.notes?.trim() || undefined,
      idempotencyKey: body.idempotencyKey,
      recordedByName: user.fullName,
      createdAt: nowIso,
    };
    try {
      postPaymentJournal(db, tenantId!, payment, user.fullName);
    } catch (err) {
      if (err instanceof AccountingDomainError) {
        throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
      }
      throw err;
    }
    db.payments.unshift(payment);

    bill.paidAmount = roundMoney(bill.paidAmount + amount);
    bill.outstandingAmount = Math.max(
      0,
      roundMoney(bill.grandTotal - bill.paidAmount - bill.debitedAmount),
    );
    bill.status = bill.outstandingAmount <= 0 ? 'paid' : 'partially_paid';
    bill.updatedAt = nowIso;
    syncPartySubledgerBalances(db, tenantId!);

    const result = { bill, payment };
    if (body.idempotencyKey) {
      db.processedIdempotencyKeys[`${tenantId}:bill_pay:${billId}:${body.idempotencyKey}`] = result;
    }
    return { matched: true, data: result };
  }

  // Payments History & Credit/Debit Notes
  const paymentsMatch = path.match(/^\/tenants\/([^/]+)\/billing\/payments\/$/);
  if (paymentsMatch && method === 'GET') {
    const tenantId = paymentsMatch[1]!;
    const user = requireAuthUser(config);
    const direction = (params.direction as string | undefined) ?? query.get('direction') ?? 'all';
    const membership = requireTenantMembership(config, user, tenantId) as { permissions: PermissionCode[] };
    const allowed: PermissionCode[] =
      direction === 'outbound_supplier'
        ? ['purchases.view', 'finance.view', 'finance.view_subledgers']
        : direction === 'inbound_customer'
          ? ['sales.view', 'finance.view', 'finance.view_subledgers']
          : ['sales.view', 'purchases.view', 'finance.view', 'finance.view_subledgers'];
    if (!hasAnyPermission(membership.permissions, allowed)) {
      throw makeError(config, 403, 'PERMISSION_DENIED', 'Insufficient permission to view payment history.');
    }
    const docId = (params.documentId as string | undefined) ?? query.get('documentId') ?? '';
    let list = db.payments.filter((p) => p.tenantId === tenantId);
    if (direction && direction !== 'all') list = list.filter((p) => p.direction === direction);
    if (docId) list = list.filter((p) => p.documentId === docId);
    return {
      matched: true,
      data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const cnMatch = path.match(/^\/tenants\/([^/]+)\/billing\/credit-notes\/$/);
  if (cnMatch && method === 'GET') {
    const tenantId = cnMatch[1]!;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId) as { permissions: PermissionCode[] };
    if (!hasAnyPermission(membership.permissions, ['returns.view', 'finance.view_subledgers', 'sales.view'])) {
      throw makeError(config, 403, 'PERMISSION_DENIED', 'Insufficient permission to view credit notes.');
    }
    return {
      matched: true,
      data: db.creditNotes
        .filter((c) => c.tenantId === tenantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  const dnMatch = path.match(/^\/tenants\/([^/]+)\/billing\/debit-notes\/$/);
  if (dnMatch && method === 'GET') {
    const tenantId = dnMatch[1]!;
    const user = requireAuthUser(config);
    const membership = requireTenantMembership(config, user, tenantId) as { permissions: PermissionCode[] };
    if (!hasAnyPermission(membership.permissions, ['returns.view', 'finance.view_subledgers', 'purchases.view'])) {
      throw makeError(config, 403, 'PERMISSION_DENIED', 'Insufficient permission to view debit notes.');
    }
    return {
      matched: true,
      data: db.debitNotes
        .filter((d) => d.tenantId === tenantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  return { matched: false };
}
