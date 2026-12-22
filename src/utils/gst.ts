export type TaxSupplyType = 'intra_state' | 'inter_state';

export type GstPricingMode = 'tax_exclusive' | 'tax_inclusive';

export interface GstLineInput {
  quantity: number;
  unitPrice: number;
  /** Discount percentage (0 - 100) applied to gross amount before tax. */
  discountPercent?: number;
  /** Fixed line discount amount (mutually cumulative with percent if supplied). */
  discountAmount?: number;
  gstRate: number;
  hsnCode?: string;
}

export interface GstLineResult {
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  gstRate: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
  lineTotal: number;
  hsnCode?: string;
}

export interface GstSummaryInput {
  lines: GstLineInput[];
  orderDiscountAmount?: number;
  additionalCharges?: number;
  /** Additional charges GST rate (defaults to weighted/0 if exempt). */
  additionalChargesGstRate?: number;
  sourceState?: string;
  placeOfSupplyState?: string;
  pricingMode?: GstPricingMode;
  applyRoundOff?: boolean;
}

export interface GstSummaryResult {
  supplyType: TaxSupplyType;
  pricingMode: GstPricingMode;
  subtotalGross: number;
  itemDiscountTotal: number;
  orderDiscountAmount: number;
  additionalCharges: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  roundOff: number;
  grandTotal: number;
  lines: GstLineResult[];
}

/**
 * Decimal-safe currency rounding to 2 decimal places using epsilon-stabilized paise arithmetic.
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function resolveSupplyType(sourceState?: string, destinationState?: string): TaxSupplyType {
  const src = (sourceState ?? '').trim().toLowerCase();
  const dst = (destinationState ?? '').trim().toLowerCase();
  if (!src || !dst) return 'intra_state';
  return src === dst ? 'intra_state' : 'inter_state';
}

export function calculateGstLine(
  input: GstLineInput,
  supplyType: TaxSupplyType,
  pricingMode: GstPricingMode = 'tax_exclusive',
  proRataOrderDiscount = 0,
): GstLineResult {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const unitPrice = Math.max(0, Number(input.unitPrice) || 0);
  const gstRate = Math.max(0, Number(input.gstRate) || 0);

  const grossAmount = roundMoney(qty * unitPrice);
  const pctDiscount = roundMoney(grossAmount * (Math.max(0, Number(input.discountPercent) || 0) / 100));
  const flatDiscount = roundMoney(Math.max(0, Number(input.discountAmount) || 0));
  const lineDiscount = Math.min(grossAmount, roundMoney(pctDiscount + flatDiscount));
  const afterItemDiscount = Math.max(0, roundMoney(grossAmount - lineDiscount - proRataOrderDiscount));

  let taxableValue = afterItemDiscount;
  let taxAmount = 0;

  if (pricingMode === 'tax_inclusive' && gstRate > 0) {
    taxableValue = roundMoney(afterItemDiscount / (1 + gstRate / 100));
    taxAmount = roundMoney(afterItemDiscount - taxableValue);
  } else {
    taxableValue = afterItemDiscount;
    taxAmount = roundMoney((taxableValue * gstRate) / 100);
  }

  let cgstRate = 0;
  let sgstRate = 0;
  let igstRate = 0;
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (supplyType === 'intra_state') {
    cgstRate = roundMoney(gstRate / 2);
    sgstRate = roundMoney(gstRate / 2);
    cgstAmount = roundMoney(taxAmount / 2);
    sgstAmount = roundMoney(taxAmount - cgstAmount);
  } else {
    igstRate = gstRate;
    igstAmount = taxAmount;
  }

  const lineTotal = roundMoney(taxableValue + cgstAmount + sgstAmount + igstAmount);

  return {
    grossAmount,
    discountAmount: roundMoney(lineDiscount + proRataOrderDiscount),
    taxableValue,
    gstRate,
    cgstRate,
    sgstRate,
    igstRate,
    cgstAmount,
    sgstAmount,
    igstAmount,
    taxAmount: roundMoney(cgstAmount + sgstAmount + igstAmount),
    lineTotal,
    hsnCode: input.hsnCode,
  };
}

export function calculateGstDocumentSummary(input: GstSummaryInput): GstSummaryResult {
  const pricingMode = input.pricingMode ?? 'tax_exclusive';
  const supplyType = resolveSupplyType(input.sourceState, input.placeOfSupplyState);
  const additionalCharges = roundMoney(Math.max(0, Number(input.additionalCharges) || 0));
  const orderDiscountRequested = roundMoney(Math.max(0, Number(input.orderDiscountAmount) || 0));

  // Compute pre-order-discount net lines so order discount distributes proportionally before tax
  const preLines = input.lines.map((line) => calculateGstLine(line, supplyType, pricingMode, 0));
  const subtotalGross = roundMoney(preLines.reduce((acc, l) => acc + l.grossAmount, 0));
  const itemDiscountTotal = roundMoney(preLines.reduce((acc, l) => acc + l.discountAmount, 0));
  const netBeforeOrderDiscount = Math.max(0, roundMoney(subtotalGross - itemDiscountTotal));
  const orderDiscountAmount = Math.min(orderDiscountRequested, netBeforeOrderDiscount);

  let remainingOrderDiscount = orderDiscountAmount;
  const computedLines = input.lines.map((line, index) => {
    let proRata = 0;
    if (orderDiscountAmount > 0 && netBeforeOrderDiscount > 0) {
      if (index === input.lines.length - 1) {
        proRata = roundMoney(remainingOrderDiscount);
      } else {
        const lineNet = Math.max(0, preLines[index]!.grossAmount - preLines[index]!.discountAmount);
        proRata = roundMoney((orderDiscountAmount * lineNet) / netBeforeOrderDiscount);
        remainingOrderDiscount = roundMoney(remainingOrderDiscount - proRata);
      }
    }
    return calculateGstLine(line, supplyType, pricingMode, proRata);
  });

  const lineTaxable = roundMoney(computedLines.reduce((acc, l) => acc + l.taxableValue, 0));
  const additionalRate = Math.max(0, Number(input.additionalChargesGstRate) || 0);
  const additionalTax = additionalCharges > 0 && additionalRate > 0 ? roundMoney((additionalCharges * additionalRate) / 100) : 0;
  const addCgst = supplyType === 'intra_state' ? roundMoney(additionalTax / 2) : 0;
  const addSgst = supplyType === 'intra_state' ? roundMoney(additionalTax - addCgst) : 0;
  const addIgst = supplyType === 'inter_state' ? additionalTax : 0;

  const cgstTotal = roundMoney(computedLines.reduce((acc, l) => acc + l.cgstAmount, 0) + addCgst);
  const sgstTotal = roundMoney(computedLines.reduce((acc, l) => acc + l.sgstAmount, 0) + addSgst);
  const igstTotal = roundMoney(computedLines.reduce((acc, l) => acc + l.igstAmount, 0) + addIgst);
  const taxTotal = roundMoney(cgstTotal + sgstTotal + igstTotal);
  const taxableValue = roundMoney(lineTaxable + additionalCharges);
  const rawTotal = roundMoney(taxableValue + taxTotal);
  const roundedTotal = input.applyRoundOff === false ? rawTotal : Math.round(rawTotal);
  const roundOff = roundMoney(roundedTotal - rawTotal);

  return {
    supplyType,
    pricingMode,
    subtotalGross,
    itemDiscountTotal,
    orderDiscountAmount,
    additionalCharges,
    taxableValue,
    cgstTotal,
    sgstTotal,
    igstTotal,
    taxTotal,
    roundOff,
    grandTotal: roundMoney(rawTotal + roundOff),
    lines: computedLines,
  };
}
