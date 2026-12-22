import type { CreditNote, DebitNote, NoteLineItem } from '@/features/billing/types/billing';
import type {
  CreatePurchaseReturnPayload,
  CreateSalesReturnPayload,
  InspectAndProcessSalesReturnPayload,
  PurchaseReturn,
  PurchaseReturnItem,
  ReplacementOrder,
  SalesReturn,
  SalesReturnItem,
} from '@/features/returns/types/returns';
import { calculateGstDocumentSummary, roundMoney } from '@/utils/gst';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  deductPurchaseReturnFromInventory,
  getStockAvailability,
  postSalesReturnToInventory,
} from '../phase3InventoryOps';
import {
  AccountingDomainError,
  assertPeriodAllowsPosting,
  postCreditNoteJournal,
  postPurchaseReturnAccounting,
  postSalesReturnInventoryJournal,
  resolvePeriodForDate,
  syncPartySubledgerBalances,
} from '../phase4PostingEngine';
import { nextDocumentNumber } from '../referenceNumbers';
import { confirmOrderWithReservation, createSalesOrderFromPayload } from './salesMockHandlers';

export function handleReturnsMockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // Sales Returns List & Create
  const srListMatch = path.match(/^\/tenants\/([^/]+)\/returns\/sales\/$/);
  if (srListMatch) {
    const tenantId = srListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'returns.view');
      let list = db.salesReturns.filter((r) => r.tenantId === tenantId);
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      if (status && status !== 'all') list = list.filter((r) => r.status === status);
      if (search) {
        list = list.filter(
          (r) =>
            r.returnNumber.toLowerCase().includes(search) ||
            r.orderNumber.toLowerCase().includes(search) ||
            r.customerName.toLowerCase().includes(search),
        );
      }
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'returns.create');
      const body = parseBody<CreateSalesReturnPayload>(config.data);
      const so = db.salesOrders.find((o) => o.id === body.salesOrderId && o.tenantId === tenantId);
      const warehouse = db.warehouses.find((w) => w.id === body.warehouseId && w.tenantId === tenantId);
      if (!so || !warehouse) {
        throw makeError(config, 404, 'ORDER_OR_WAREHOUSE_NOT_FOUND', 'Valid sales order and warehouse required.');
      }
      if (so.dispatchedQuantity <= 0) {
        throw makeError(config, 400, 'NOT_YET_DISPATCHED', 'Sales returns apply only to dispatched/delivered orders.');
      }

      const items: SalesReturnItem[] = [];
      let totalVal = 0;

      for (const reqLine of body.items) {
        const qty = Math.max(0, Number(reqLine.returnedQuantity));
        if (qty === 0) continue;
        const prod = db.products.find((p) => p.id === reqLine.productId && p.tenantId === tenantId);
        if (!prod) throw makeError(config, 404, 'PRODUCT_NOT_FOUND', 'Returned product not found.');
        const tenantObj = db.tenants.find((t) => t.id === tenantId);
        const regime = tenantObj?.registration.taxRegistrationType ?? 'Regular GST';
        if (regime !== 'Regular GST' && Number(reqLine.gstRate || 0) > 0) {
          throw makeError(
            config,
            400,
            'TAX_REGIME_GST_DISALLOWED',
            `Tenant registration "${regime}" cannot issue sales return GST credits.`,
          );
        }

        const soItem = so.items.find((i) => i.productId === prod.id && (i.variantId ?? null) === (reqLine.variantId ?? null));
        if (!soItem) {
          throw makeError(config, 400, 'PRODUCT_NOT_IN_ORDER', `${prod.name} was not part of ${so.orderNumber}.`);
        }

        const previouslyReturned = db.salesReturns
          .filter((r) => r.salesOrderId === so.id && !['rejected', 'cancelled'].includes(r.status))
          .flatMap((r) => r.items)
          .filter((i) => i.productId === prod.id && (i.variantId ?? null) === (reqLine.variantId ?? null))
          .reduce((s, i) => s + i.returnedQuantity, 0);

        const maxEligible = soItem.dispatchedQuantity - previouslyReturned;
        if (qty > maxEligible) {
          throw makeError(
            config,
            400,
            'RETURN_EXCEEDS_DISPATCHED',
            `${prod.name}: cannot return ${qty}; only ${maxEligible} dispatched unit(s) eligible.`,
          );
        }

        const lineTotal = roundMoney(qty * Number(reqLine.unitPrice) * (1 + Number(reqLine.gstRate) / 100));
        totalVal = roundMoney(totalVal + lineTotal);

        items.push({
          id: `sri-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          salesOrderItemId: soItem.id,
          productId: prod.id,
          productName: prod.name,
          sku: soItem.sku,
          variantId: soItem.variantId ?? null,
          variantName: soItem.variantName,
          unitName: prod.primaryUnitName,
          returnedQuantity: qty,
          unitPrice: Number(reqLine.unitPrice),
          gstRate: Number(reqLine.gstRate),
          lineTotal,
        });
      }

      if (items.length === 0) {
        throw makeError(config, 400, 'EMPTY_RETURN_ITEMS', 'Enter return quantity for at least one line.');
      }

      const invoice = body.invoiceId
        ? db.salesInvoices.find((i) => i.id === body.invoiceId && i.tenantId === tenantId)
        : db.salesInvoices.find((i) => i.salesOrderId === so.id && i.status !== 'cancelled');
      const nowIso = new Date().toISOString();

      const created: SalesReturn = {
        id: `sr-${Date.now()}`,
        tenantId,
        returnNumber: nextDocumentNumber(db.docSequences, tenantId, 'SR'),
        customerId: so.customerId,
        customerName: so.customerName,
        salesOrderId: so.id,
        orderNumber: so.orderNumber,
        invoiceId: invoice?.id,
        invoiceNumber: invoice?.invoiceNumber,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        returnDate: body.returnDate || nowIso.slice(0, 10),
        reason: body.reason,
        status: body.submitForApproval ? 'pending_approval' : 'draft',
        items,
        totalReturnValue: totalVal,
        stockPosted: false,
        notes: body.notes?.trim() || undefined,
        attachments: [],
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.salesReturns.unshift(created);
      return { matched: true, data: created };
    }
  }

  // Sales Return Actions: submit, approve, reject, inspect-process, create-replacement
  const srActionMatch = path.match(/^\/tenants\/([^/]+)\/returns\/sales\/([^/]+)\/([^/]+)\/$/);
  if (srActionMatch && method === 'POST') {
    const [, tenantId, srId, action] = srActionMatch;
    const user = requireAuthUser(config);
    const sr = db.salesReturns.find((r) => r.id === srId && r.tenantId === tenantId);
    if (!sr) throw makeError(config, 404, 'SALES_RETURN_NOT_FOUND', 'Sales return not found.');
    const nowIso = new Date().toISOString();

    if (action === 'submit') {
      requireTenantMembership(config, user, tenantId!, 'returns.create');
      if (sr.status !== 'draft') throw makeError(config, 400, 'INVALID_TRANSITION', 'Must be draft.');
      sr.status = 'pending_approval';
      sr.updatedAt = nowIso;
      return { matched: true, data: sr };
    }

    if (action === 'approve') {
      requireTenantMembership(config, user, tenantId!, 'returns.approve');
      if (!['draft', 'submitted', 'pending_approval'].includes(sr.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Return cannot be approved from current status.');
      }
      sr.status = 'approved';
      sr.approvedByName = user.fullName;
      sr.updatedAt = nowIso;
      return { matched: true, data: sr };
    }

    if (action === 'reject') {
      requireTenantMembership(config, user, tenantId!, 'returns.approve');
      if (['completed', 'cancelled', 'rejected'].includes(sr.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Return already closed.');
      }
      sr.status = 'rejected';
      sr.updatedAt = nowIso;
      return { matched: true, data: sr };
    }

    if (action === 'inspect-process') {
      requireTenantMembership(config, user, tenantId!, 'returns.inspect');
      requireTenantMembership(config, user, tenantId!, 'returns.process');
      const body = parseBody<InspectAndProcessSalesReturnPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:sr_inspect:${srId}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (sr.stockPosted || ['completed', 'rejected', 'cancelled'].includes(sr.status)) {
        throw makeError(
          config,
          409,
          'RETURN_ALREADY_PROCESSED',
          'Return inspection and stock posting was already completed.',
        );
      }
      if (!['approved', 'under_inspection'].includes(sr.status)) {
        throw makeError(config, 400, 'RETURN_NOT_APPROVED', 'Sales return must be approved before inspection.');
      }

      // Pre-validate fiscal period, return lines, and tax regime BEFORE mutating inventory or GL
      const tenant = db.tenants.find((t) => t.id === tenantId);
      const taxRegime = tenant?.registration.taxRegistrationType ?? 'Regular GST';
      try {
        assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, sr.returnDate || nowIso.slice(0, 10)));
        if (body.createCreditNote) {
          assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, nowIso.slice(0, 10)));
        }
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
      for (const reqItem of body.items) {
        const srItem = sr.items.find((i) => i.id === reqItem.itemId);
        if (!srItem) throw makeError(config, 404, 'RETURN_ITEM_NOT_FOUND', 'Return item line not found.');
        if (
          body.createCreditNote &&
          !['reject_return', 'replacement'].includes(reqItem.disposition) &&
          srItem.gstRate > 0 &&
          taxRegime !== 'Regular GST'
        ) {
          throw makeError(
            config,
            400,
            'TAX_REGIME_GST_DISALLOWED',
            `Tenant registration "${taxRegime}" cannot reverse Indian output GST on credit notes.`,
          );
        }
      }

      for (const reqItem of body.items) {
        const srItem = sr.items.find((i) => i.id === reqItem.itemId)!;
        srItem.inspectionCondition = reqItem.inspectionCondition;
        srItem.disposition = reqItem.disposition;
        srItem.inspectionNotes = reqItem.inspectionNotes?.trim() || undefined;

        postSalesReturnToInventory(db, {
          tenantId: tenantId!,
          returnNumber: sr.returnNumber,
          warehouseId: sr.warehouseId,
          actorName: user.fullName,
          productId: srItem.productId,
          variantId: srItem.variantId,
          quantity: srItem.returnedQuantity,
          disposition: reqItem.disposition,
        });
      }

      const hasAnyAccepted = sr.items.some((i) => i.disposition !== 'reject_return');
      sr.stockPosted = true;
      sr.stockPostedAt = nowIso;
      sr.inspectedByName = user.fullName;
      sr.inspectedAt = nowIso;
      sr.status = hasAnyAccepted ? 'completed' : 'rejected';
      if (body.notes) sr.notes = `${sr.notes ?? ''}\n[QC Inspection]: ${body.notes.trim()}`.trim();
      sr.updatedAt = nowIso;

      let creditNote: CreditNote | undefined;
      if (body.createCreditNote && hasAnyAccepted) {
        const eligibleItems = sr.items.filter(
          (i) => i.disposition && !['reject_return', 'replacement'].includes(i.disposition),
        );
        if (eligibleItems.length > 0) {
          const warehouse = db.warehouses.find((w) => w.id === sr.warehouseId);
          const customer = db.customers.find((c) => c.id === sr.customerId);
          const gst = calculateGstDocumentSummary({
            sourceState: warehouse?.address.state,
            placeOfSupplyState: customer?.shippingAddress.state,
            lines: eligibleItems.map((i) => ({
              quantity: i.returnedQuantity,
              unitPrice: i.unitPrice,
              gstRate: i.gstRate,
            })),
          });
          const noteLines: NoteLineItem[] = eligibleItems.map((i, idx) => ({
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            quantity: i.returnedQuantity,
            unitPrice: i.unitPrice,
            gstRate: i.gstRate,
            taxAmount: gst.lines[idx]!.taxAmount,
            lineTotal: gst.lines[idx]!.lineTotal,
          }));
          creditNote = {
            id: `cn-${Date.now()}`,
            tenantId: tenantId!,
            creditNoteNumber: nextDocumentNumber(db.docSequences, tenantId!, 'CN'),
            customerId: sr.customerId,
            customerName: sr.customerName,
            invoiceId: sr.invoiceId,
            invoiceNumber: sr.invoiceNumber,
            salesReturnId: sr.id,
            returnNumber: sr.returnNumber,
            reason: `Sales Return ${sr.returnNumber} (${sr.reason})`,
            items: noteLines,
            taxableValue: gst.taxableValue,
            cgstTotal: gst.cgstTotal,
            sgstTotal: gst.sgstTotal,
            igstTotal: gst.igstTotal,
            roundOff: gst.roundOff,
            grandTotal: gst.grandTotal,
            status: 'issued',
            issueDate: nowIso.slice(0, 10),
            notes: 'Generated automatically from approved return inspection.',
            createdByName: user.fullName,
            createdAt: nowIso,
          };
          db.creditNotes.unshift(creditNote);
          sr.creditNoteId = creditNote.id;
          sr.creditNoteNumber = creditNote.creditNoteNumber;

          if (sr.invoiceId) {
            const inv = db.salesInvoices.find((i) => i.id === sr.invoiceId && i.tenantId === tenantId);
            if (inv && inv.status !== 'cancelled') {
              const applied = Math.min(roundMoney(inv.outstandingAmount), roundMoney(creditNote.grandTotal));
              const unapplied = roundMoney(creditNote.grandTotal - applied);
              inv.creditedAmount = roundMoney(inv.creditedAmount + applied);
              inv.outstandingAmount = Math.max(
                0,
                roundMoney(inv.grandTotal - inv.paidAmount - inv.creditedAmount),
              );
              if (inv.outstandingAmount === 0 && inv.paidAmount === 0) inv.status = 'credited';
              creditNote.appliedAmount = applied;
              creditNote.unappliedAmount = unapplied;
              creditNote.status = applied > 0 && unapplied === 0 ? 'applied' : 'issued';
            }
          } else {
            creditNote.appliedAmount = 0;
            creditNote.unappliedAmount = creditNote.grandTotal;
          }
        }
      }

      try {
        if (hasAnyAccepted) {
          postSalesReturnInventoryJournal(db, tenantId!, sr, user.fullName);
        }
        if (creditNote) {
          postCreditNoteJournal(db, tenantId!, creditNote, user.fullName);
        }
      } catch (err) {
        if (err instanceof AccountingDomainError) {
          throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
        }
        throw err;
      }
      syncPartySubledgerBalances(db, tenantId!);

      const result = { salesReturn: sr, creditNote };
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:sr_inspect:${srId}:${body.idempotencyKey}`] = result;
      }
      return { matched: true, data: result };
    }

    if (action === 'create-replacement') {
      requireTenantMembership(config, user, tenantId!, 'returns.manage_replacements');
      if (!['approved', 'completed'].includes(sr.status) || sr.replacementOrderId) {
        throw makeError(
          config,
          400,
          'REPLACEMENT_INELIGIBLE',
          'Return must be approved/completed and not already have a replacement order.',
        );
      }
      const origOrder = db.salesOrders.find((o) => o.id === sr.salesOrderId && o.tenantId === tenantId);
      const body = parseBody<{ warehouseId?: string; notes?: string }>(config.data ?? {});
      const targetWhId = body.warehouseId || sr.warehouseId;
      const wh = db.warehouses.find((w) => w.id === targetWhId && w.tenantId === tenantId);
      if (!wh) throw makeError(config, 404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found.');

      let repOrder;
      try {
        repOrder = createSalesOrderFromPayload(
          db,
          tenantId!,
          user.fullName,
          {
            customerId: sr.customerId,
            warehouseId: targetWhId,
            orderDate: nowIso.slice(0, 10),
            paymentTerms: origOrder?.paymentTerms ?? 'Immediate',
            notes: `Zero-charge replacement shipment for Sales Return ${sr.returnNumber}. ${body.notes ?? ''}`.trim(),
            approveCreditOverride: true,
            items: sr.items.map((item) => ({
              productId: item.productId,
              variantId: item.variantId,
              quantity: item.returnedQuantity,
              unitPrice: 0,
              discountPercent: 0,
              gstRate: 0,
            })),
          },
          true,
        );
      } catch (err) {
        throw makeError(
          config,
          400,
          'REPLACEMENT_ORDER_FAILED',
          err instanceof Error ? err.message : 'Could not build replacement order.',
        );
      }
      repOrder.isReplacementOrder = true;
      repOrder.sourceReturnId = sr.id;

      // Reserve warehouse stock using the exact sales reservation rules!
      confirmOrderWithReservation(db, repOrder, user.fullName, false, makeError, config);
      db.salesOrders.unshift(repOrder);

      const repNumber = nextDocumentNumber(db.docSequences, tenantId!, 'REP');
      const replacement: ReplacementOrder = {
        id: `rep-${Date.now()}`,
        tenantId: tenantId!,
        replacementNumber: repNumber,
        salesReturnId: sr.id,
        returnNumber: sr.returnNumber,
        customerId: sr.customerId,
        customerName: sr.customerName,
        warehouseId: wh.id,
        warehouseName: wh.name,
        linkedSalesOrderId: repOrder.id,
        linkedSalesOrderNumber: repOrder.orderNumber,
        items: sr.items.map((i) => ({
          productId: i.productId,
          productName: i.productName,
          sku: i.sku,
          variantId: i.variantId ?? null,
          variantName: i.variantName,
          quantity: i.returnedQuantity,
        })),
        status: 'reserved',
        notes: body.notes?.trim() || undefined,
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.replacements.unshift(replacement);

      sr.replacementOrderId = replacement.id;
      sr.replacementNumber = repNumber;
      sr.updatedAt = nowIso;

      return { matched: true, data: { salesReturn: sr, replacement, salesOrder: repOrder } };
    }
  }

  // Purchase Returns List & Create
  const prnListMatch = path.match(/^\/tenants\/([^/]+)\/returns\/purchases\/$/);
  if (prnListMatch) {
    const tenantId = prnListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'returns.view');
      let list = db.purchaseReturns.filter((r) => r.tenantId === tenantId);
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      if (status && status !== 'all') list = list.filter((r) => r.status === status);
      return {
        matched: true,
        data: [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'returns.create');
      const body = parseBody<CreatePurchaseReturnPayload>(config.data);
      const po = db.purchaseOrders.find((p) => p.id === body.purchaseOrderId && p.tenantId === tenantId);
      const grn = db.grns.find(
        (g) => g.id === body.grnId && g.tenantId === tenantId && g.purchaseOrderId === body.purchaseOrderId,
      );
      const wh = db.warehouses.find((w) => w.id === body.warehouseId && w.tenantId === tenantId);
      if (!po || !grn || !wh) {
        throw makeError(config, 404, 'GRN_OR_PO_NOT_FOUND', 'Valid PO, GRN, and warehouse required.');
      }

      const items: PurchaseReturnItem[] = [];
      let totalVal = 0;

      for (const reqLine of body.items) {
        const qty = Math.max(0, Number(reqLine.returnQuantity));
        if (qty === 0) continue;

        const grnItem = grn.items.find(
          (i) => i.productId === reqLine.productId && (i.variantId ?? null) === (reqLine.variantId ?? null),
        );
        if (!grnItem) {
          throw makeError(config, 400, 'ITEM_NOT_IN_GRN', 'Returned product was not accepted on selected GRN.');
        }

        const previouslyReturned = db.purchaseReturns
          .filter((r) => r.grnId === grn.id && r.status !== 'cancelled')
          .flatMap((r) => r.items)
          .filter((i) => i.productId === reqLine.productId && (i.variantId ?? null) === (reqLine.variantId ?? null))
          .reduce((s, i) => s + i.returnQuantity, 0);

        const maxEligible = grnItem.acceptedQuantity - previouslyReturned;
        if (qty > maxEligible) {
          throw makeError(
            config,
            400,
            'RETURN_EXCEEDS_RECEIVED',
            `${grnItem.productName}: cannot return ${qty}; eligible received balance is ${maxEligible}.`,
          );
        }

        const poItem = po.items.find((pi) => pi.id === grnItem.poItemId);
        const gstRate = poItem?.gstRate ?? 18;
        const lineTotal = roundMoney(qty * grnItem.unitCost * (1 + gstRate / 100));
        totalVal = roundMoney(totalVal + lineTotal);

        items.push({
          id: `prni-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          productId: grnItem.productId,
          productName: grnItem.productName,
          sku: grnItem.sku,
          variantId: grnItem.variantId ?? null,
          variantName: grnItem.variantName,
          unitName: grnItem.unitName,
          receivedQuantity: grnItem.acceptedQuantity,
          previouslyReturnedQuantity: previouslyReturned,
          returnQuantity: qty,
          unitCost: grnItem.unitCost,
          gstRate,
          lineTotal,
          batchNumber: reqLine.batchNumber || grnItem.batchNumber,
          deductFrom: reqLine.deductFrom,
        });
      }

      if (items.length === 0) {
        throw makeError(config, 400, 'ZERO_RETURN_QTY', 'Enter return quantity for at least one GRN item.');
      }

      const bill = body.purchaseBillId
        ? db.purchaseBills.find((b) => b.id === body.purchaseBillId && b.tenantId === tenantId)
        : db.purchaseBills.find((b) => b.grnIds.includes(grn.id) && b.status !== 'cancelled');
      const nowIso = new Date().toISOString();

      const created: PurchaseReturn = {
        id: `prn-${Date.now()}`,
        tenantId,
        returnNumber: nextDocumentNumber(db.docSequences, tenantId, 'PRN'),
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        purchaseOrderId: po.id,
        poNumber: po.poNumber,
        grnId: grn.id,
        grnNumber: grn.grnNumber,
        purchaseBillId: bill?.id,
        billNumber: bill?.billNumber,
        warehouseId: wh.id,
        warehouseName: wh.name,
        returnDate: body.returnDate || nowIso.slice(0, 10),
        reason: body.reason,
        status: body.submitForApproval ? 'pending_approval' : 'draft',
        items,
        totalReturnValue: totalVal,
        stockDeducted: false,
        notes: body.notes?.trim() || undefined,
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.purchaseReturns.unshift(created);
      return { matched: true, data: created };
    }
  }

  // Purchase Return Actions: approve, prepare, dispatch, complete, cancel
  const prnActionMatch = path.match(/^\/tenants\/([^/]+)\/returns\/purchases\/([^/]+)\/([^/]+)\/$/);
  if (prnActionMatch && method === 'POST') {
    const [, tenantId, prnId, action] = prnActionMatch;
    const user = requireAuthUser(config);
    const prn = db.purchaseReturns.find((r) => r.id === prnId && r.tenantId === tenantId);
    if (!prn) throw makeError(config, 404, 'PURCHASE_RETURN_NOT_FOUND', 'Purchase return not found.');
    const nowIso = new Date().toISOString();

    if (action === 'approve') {
      requireTenantMembership(config, user, tenantId!, 'returns.approve');
      if (!['draft', 'pending_approval'].includes(prn.status)) {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Return cannot be approved.');
      }
      prn.status = 'approved';
      prn.approvedByName = user.fullName;
      prn.updatedAt = nowIso;
      return { matched: true, data: prn };
    }

    if (action === 'dispatch' || action === 'complete') {
      requireTenantMembership(config, user, tenantId!, 'returns.process');
      const body = parseBody<{ idempotencyKey?: string }>(config.data ?? {});
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:prn_dispatch:${prnId}:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (prn.stockDeducted && action === 'dispatch') {
        throw makeError(config, 409, 'ALREADY_DEDUCTED', 'Purchase return stock was already deducted.');
      }

      let debitNote: DebitNote | undefined;
      if (!prn.stockDeducted) {
        if (!['approved', 'prepared'].includes(prn.status)) {
          throw makeError(config, 400, 'RETURN_NOT_APPROVED', 'Purchase return must be approved before dispatch.');
        }

        try {
          assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, prn.returnDate || nowIso.slice(0, 10)));
          assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId!, nowIso.slice(0, 10)));
        } catch (err) {
          if (err instanceof AccountingDomainError) {
            throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
          }
          throw err;
        }

        const prnTenant = db.tenants.find((t) => t.id === tenantId);
        const prnTaxRegime = prnTenant?.registration.taxRegistrationType ?? 'Regular GST';
        if (prnTaxRegime === 'VAT / International' && prn.items.some((i) => i.gstRate > 0)) {
          throw makeError(
            config,
            400,
            'UNSUPPORTED_TAX_REGIME',
            'VAT / International tenants cannot post Indian CGST/SGST/IGST accounts on purchase return debit notes.',
          );
        }

        // Pre-validate ALL line stock availability BEFORE mutating inventory
        for (const item of prn.items) {
          const avail = getStockAvailability(
            db,
            tenantId!,
            item.productId,
            prn.warehouseId,
            item.variantId,
          );
          const pool = item.deductFrom === 'damaged' ? avail.damagedQuantity : avail.availableQuantity;
          if (pool < item.returnQuantity) {
            throw makeError(
              config,
              400,
              'RETURN_STOCK_DEDUCT_ERROR',
              `${item.productName}: ${item.deductFrom} stock (${pool}) is less than return quantity (${item.returnQuantity}).`,
            );
          }
        }

        for (const item of prn.items) {
          const res = deductPurchaseReturnFromInventory(db, {
            tenantId: tenantId!,
            returnNumber: prn.returnNumber,
            warehouseId: prn.warehouseId,
            actorName: user.fullName,
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.returnQuantity,
            deductFrom: item.deductFrom,
          });
          if (!res.ok) {
            throw makeError(config, 400, 'RETURN_STOCK_DEDUCT_ERROR', res.error ?? 'Insufficient stock to return.');
          }
        }
        prn.stockDeducted = true;
        prn.stockDeductedAt = nowIso;

        const supplier = db.suppliers.find((s) => s.id === prn.supplierId);
        const warehouse = db.warehouses.find((w) => w.id === prn.warehouseId);
        const gst = calculateGstDocumentSummary({
          sourceState: supplier?.address.state,
          placeOfSupplyState: warehouse?.address.state,
          lines: prn.items.map((i) => ({
            quantity: i.returnQuantity,
            unitPrice: i.unitCost,
            gstRate: i.gstRate,
          })),
        });
        debitNote = {
          id: `dn-${Date.now()}`,
          tenantId: tenantId!,
          debitNoteNumber: nextDocumentNumber(db.docSequences, tenantId!, 'DN'),
          supplierId: prn.supplierId,
          supplierName: prn.supplierName,
          purchaseBillId: prn.purchaseBillId,
          billNumber: prn.billNumber,
          purchaseReturnId: prn.id,
          returnNumber: prn.returnNumber,
          reason: `Purchase Return ${prn.returnNumber} (${prn.reason})`,
          items: prn.items.map((i, idx) => ({
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            quantity: i.returnQuantity,
            unitPrice: i.unitCost,
            gstRate: i.gstRate,
            taxAmount: gst.lines[idx]!.taxAmount,
            lineTotal: gst.lines[idx]!.lineTotal,
          })),
          taxableValue: gst.taxableValue,
          cgstTotal: gst.cgstTotal,
          sgstTotal: gst.sgstTotal,
          igstTotal: gst.igstTotal,
          roundOff: gst.roundOff,
          grandTotal: gst.grandTotal,
          status: 'issued',
          issueDate: nowIso.slice(0, 10),
          createdByName: user.fullName,
          createdAt: nowIso,
        };
        db.debitNotes.unshift(debitNote);
        prn.debitNoteId = debitNote.id;
        prn.debitNoteNumber = debitNote.debitNoteNumber;

        if (prn.purchaseBillId) {
          const bill = db.purchaseBills.find((b) => b.id === prn.purchaseBillId && b.tenantId === tenantId);
          if (bill && bill.status !== 'cancelled') {
            const applied = Math.min(roundMoney(bill.outstandingAmount), roundMoney(debitNote.grandTotal));
            const unapplied = roundMoney(debitNote.grandTotal - applied);
            bill.debitedAmount = roundMoney(bill.debitedAmount + applied);
            bill.outstandingAmount = Math.max(
              0,
              roundMoney(bill.grandTotal - bill.paidAmount - bill.debitedAmount),
            );
            if (bill.outstandingAmount === 0) bill.status = 'paid';
            debitNote.appliedAmount = applied;
            debitNote.unappliedAmount = unapplied;
            debitNote.status = applied > 0 && unapplied === 0 ? 'applied' : 'issued';
          }
        } else {
          debitNote.appliedAmount = 0;
          debitNote.unappliedAmount = debitNote.grandTotal;
        }
        try {
          postPurchaseReturnAccounting(db, tenantId!, prn, debitNote, user.fullName);
        } catch (err) {
          if (err instanceof AccountingDomainError) {
            throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
          }
          throw err;
        }
        syncPartySubledgerBalances(db, tenantId!);
      }

      prn.status = action === 'complete' ? 'completed' : 'dispatched_to_supplier';
      prn.updatedAt = nowIso;
      const result = { purchaseReturn: prn, debitNote };
      if (body.idempotencyKey) {
        db.processedIdempotencyKeys[`${tenantId}:prn_dispatch:${prnId}:${body.idempotencyKey}`] = result;
      }
      return { matched: true, data: result };
    }

    if (action === 'cancel') {
      requireTenantMembership(config, user, tenantId!, 'returns.approve');
      if (prn.stockDeducted || prn.status === 'completed') {
        throw makeError(config, 400, 'CANNOT_CANCEL_RETURN', 'Dispatched or completed returns cannot be cancelled.');
      }
      prn.status = 'cancelled';
      prn.updatedAt = nowIso;
      return { matched: true, data: prn };
    }
  }

  // Replacement Orders
  const repMatch = path.match(/^\/tenants\/([^/]+)\/returns\/replacements\/$/);
  if (repMatch && method === 'GET') {
    const tenantId = repMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'returns.view');
    const list = db.replacements
      .filter((r) => r.tenantId === tenantId)
      .map((r) => {
        const linkedSo = db.salesOrders.find((o) => o.id === r.linkedSalesOrderId);
        return {
          ...r,
          status:
            linkedSo?.status === 'delivered'
              ? 'completed'
              : linkedSo?.status === 'dispatched'
                ? 'dispatched'
                : linkedSo && ['picking', 'packing', 'ready_for_dispatch'].includes(linkedSo.status)
                  ? 'in_fulfilment'
                  : r.status,
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { matched: true, data: list };
  }

  return { matched: false };
}
