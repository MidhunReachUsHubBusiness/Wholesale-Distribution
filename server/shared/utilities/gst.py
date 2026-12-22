from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP


def round_money_dec(value: Decimal | int | float | str) -> Decimal:
    return Decimal(str(value or '0')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def to_minor_units(value: Decimal | int | float | str) -> int:
    return int((Decimal(str(value or '0')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP) * 100))


def from_minor_units(minor: int) -> float:
    return float((Decimal(int(minor)) / Decimal('100')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def resolve_supply_type(source_state: str | None, target_state: str | None) -> str:
    src = (source_state or '').strip().lower()
    dst = (target_state or '').strip().lower()
    if src and dst and src != dst:
        return 'inter_state'
    return 'intra_state'


@dataclass(frozen=True)
class CalculatedGstLine:
    discount_amount: Decimal
    taxable_value: Decimal
    cgst_amount: Decimal
    sgst_amount: Decimal
    igst_amount: Decimal
    line_total: Decimal


@dataclass(frozen=True)
class CalculatedGstSummary:
    supply_type: str
    pricing_mode: str
    subtotal_gross: Decimal
    item_discount_total: Decimal
    order_discount_amount: Decimal
    additional_charges: Decimal
    taxable_value: Decimal
    cgst_total: Decimal
    sgst_total: Decimal
    igst_total: Decimal
    tax_total: Decimal
    round_off: Decimal
    grand_total: Decimal
    lines: list[CalculatedGstLine]


def calculate_gst_document(
    *,
    source_state: str | None,
    place_of_supply_state: str | None,
    pricing_mode: str = 'exclusive',
    order_discount_amount: Decimal | float | int = 0,
    additional_charges: Decimal | float | int = 0,
    lines: list[dict],
) -> CalculatedGstSummary:
    """
    Decimal-exact GST document calculation supporting intra-state CGST+SGST,
    inter-state IGST, exclusive/inclusive pricing, pro-rata order discount, and round-off.
    """
    supply_type = resolve_supply_type(source_state, place_of_supply_state)
    mode = 'inclusive' if pricing_mode == 'inclusive' else 'exclusive'
    ord_disc = max(Decimal('0.00'), round_money_dec(order_discount_amount))
    charges = max(Decimal('0.00'), round_money_dec(additional_charges))

    raw_grosses: list[Decimal] = []
    line_discounts: list[Decimal] = []
    after_line_discounts: list[Decimal] = []

    for row in lines:
        qty = Decimal(str(row['quantity']))
        unit_price = Decimal(str(row.get('unit_price', row.get('purchase_price', 0))))
        disc_pct = Decimal(str(row.get('discount_percent', 0)))
        gross = round_money_dec(qty * unit_price)
        disc = round_money_dec(gross * disc_pct / Decimal('100'))
        net_after_line = max(Decimal('0.00'), gross - disc)
        raw_grosses.append(gross)
        line_discounts.append(disc)
        after_line_discounts.append(net_after_line)

    subtotal_gross = sum(raw_grosses, Decimal('0.00'))
    item_discount_total = sum(line_discounts, Decimal('0.00'))
    net_base_sum = sum(after_line_discounts, Decimal('0.00'))
    eff_order_discount = min(ord_disc, net_base_sum)

    allocated_order_discounts: list[Decimal] = []
    allocated_so_far = Decimal('0.00')
    for idx, net_val in enumerate(after_line_discounts):
        if net_base_sum <= Decimal('0.00') or eff_order_discount <= Decimal('0.00'):
            alloc = Decimal('0.00')
        elif idx == len(after_line_discounts) - 1:
            alloc = eff_order_discount - allocated_so_far
        else:
            alloc = round_money_dec(eff_order_discount * net_val / net_base_sum)
            allocated_so_far += alloc
        allocated_order_discounts.append(alloc)

    calc_lines: list[CalculatedGstLine] = []
    total_taxable = Decimal('0.00')
    total_cgst = Decimal('0.00')
    total_sgst = Decimal('0.00')
    total_igst = Decimal('0.00')

    for idx, row in enumerate(lines):
        gst_rate = Decimal(str(row.get('gst_rate', 0)))
        net_after_all = max(Decimal('0.00'), after_line_discounts[idx] - allocated_order_discounts[idx])
        if mode == 'inclusive' and gst_rate > Decimal('0'):
            taxable = round_money_dec(net_after_all / (Decimal('1') + gst_rate / Decimal('100')))
            tax = round_money_dec(net_after_all - taxable)
        else:
            taxable = net_after_all
            tax = round_money_dec(taxable * gst_rate / Decimal('100'))

        if supply_type == 'inter_state':
            cgst = Decimal('0.00')
            sgst = Decimal('0.00')
            igst = tax
        else:
            cgst = round_money_dec(tax / Decimal('2'))
            sgst = round_money_dec(tax - cgst)
            igst = Decimal('0.00')

        line_total = round_money_dec(taxable + cgst + sgst + igst)
        calc_lines.append(
            CalculatedGstLine(
                discount_amount=line_discounts[idx],
                taxable_value=taxable,
                cgst_amount=cgst,
                sgst_amount=sgst,
                igst_amount=igst,
                line_total=line_total,
            )
        )
        total_taxable += taxable
        total_cgst += cgst
        total_sgst += sgst
        total_igst += igst

    tax_total = total_cgst + total_sgst + total_igst
    raw_grand = total_taxable + charges + tax_total
    rounded_grand = Decimal(str(raw_grand)).quantize(Decimal('1'), rounding=ROUND_HALF_UP).quantize(Decimal('0.01'))
    round_off = round_money_dec(rounded_grand - raw_grand)

    return CalculatedGstSummary(
        supply_type=supply_type,
        pricing_mode=mode,
        subtotal_gross=subtotal_gross,
        item_discount_total=item_discount_total,
        order_discount_amount=eff_order_discount,
        additional_charges=charges,
        taxable_value=total_taxable,
        cgst_total=total_cgst,
        sgst_total=total_sgst,
        igst_total=total_igst,
        tax_total=tax_total,
        round_off=round_off,
        grand_total=rounded_grand,
        lines=calc_lines,
    )
