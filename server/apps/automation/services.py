from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.catalog.models import Product
from apps.communications.models import CustomerFollowUpTask
from apps.communications.services import (
    dispatch_external_mock_communication,
    push_internal_employee_notification,
)
from apps.core.services import next_document_number
from apps.customers.models import Customer
from apps.inventory.models import InventoryStock
from apps.notifications.models import Notification
from apps.purchasing.models import PurchaseOrder, PurchaseRequisition, RequisitionItem
from apps.sales.models import SalesInvoice, SalesOrder
from apps.tenancy.models import BusinessMembership, Tenant
from apps.warehouses.models import Warehouse
from shared.exceptions import AppBaseException

from .models import AutomationExecution, AutomationRule, DomainEvent

MAX_EVENT_RECURSION_DEPTH = 2


def _retry_at(attempt_count: int):
    minutes = min(60, (2 ** attempt_count) * 5)
    return timezone.now() + timedelta(minutes=minutes)


def _execute_rule_for_source(
    *,
    tenant: Tenant,
    rule: AutomationRule,
    trigger_type: str,
    event: DomainEvent | None,
    correlation_id: str,
    idempotency_key: str,
    source_entity_type: str,
    source_entity_id: str,
    source_reference: str,
    actor_name: str,
    payload: dict,
    existing_execution: AutomationExecution | None = None,
) -> AutomationExecution | None:
    if existing_execution is None:
        if AutomationExecution.objects.filter(
            tenant=tenant,
            idempotency_key=idempotency_key,
        ).exclude(status=AutomationExecution.Status.CANCELLED).exists():
            return None
        execution = AutomationExecution.objects.create(
            tenant=tenant,
            execution_number=next_document_number(tenant, 'EXE'),
            rule=rule,
            event=event,
            trigger_mode=rule.trigger_mode,
            trigger_type=trigger_type,
            correlation_id=correlation_id,
            idempotency_key=idempotency_key,
            source_entity_type=source_entity_type,
            source_entity_id=str(source_entity_id),
            source_reference=source_reference,
            status=AutomationExecution.Status.RUNNING,
            attempt_count=1,
            max_retries=rule.max_retries,
            generated_action_refs=[],
        )
    else:
        execution = existing_execution
        execution.attempt_count += 1
        execution.status = AutomationExecution.Status.RUNNING
        execution.failure_reason = ''
        execution.save(update_fields=['attempt_count', 'status', 'failure_reason', 'updated_at'])

    cfg = dict(rule.action_config or {})
    if cfg.get('simulateFailure'):
        execution.failure_reason = 'SIMULATED_PROVIDER_TIMEOUT: Downstream mock worker flagged retry test failure.'
        if execution.attempt_count <= execution.max_retries:
            execution.status = AutomationExecution.Status.RETRYING
            execution.next_retry_at = _retry_at(execution.attempt_count)
        else:
            execution.status = AutomationExecution.Status.FAILED
            execution.next_retry_at = None
        execution.save()
        rule.last_triggered_at = timezone.now()
        if existing_execution is None:
            rule.execution_count += 1
        rule.save(update_fields=['last_triggered_at', 'execution_count', 'updated_at'])
        return execution

    refs = list(execution.generated_action_refs or [])
    summary = 'Completed automated workflow action.'

    try:
        if rule.action_type == AutomationRule.ActionType.NOTIFY_EMPLOYEE_ROLE:
            target_role = str(cfg.get('targetRoleName') or 'Business Manager')
            title_map = {
                'order.confirmed': f'Order Ready for Picking: {source_reference or source_entity_id}',
                'grn.completed': f'GRN Received: {source_reference or source_entity_id}',
                'delivery.failed': f'Delivery Failed Alert: {source_reference or source_entity_id}',
                'schedule.supplier_delivery_delayed': f'Supplier Delivery Overdue: {source_reference or source_entity_id}',
            }
            title = title_map.get(trigger_type, f'Workflow Alert: {rule.name}')
            desc = str(payload.get('summary') or f'{rule.name} triggered for {source_reference or source_entity_id}.')
            url_map = {
                'order.confirmed': '/app/fulfilment/picking',
                'grn.completed': '/app/purchasing/orders',
                'schedule.supplier_delivery_delayed': '/app/purchasing/orders',
                'delivery.failed': '/app/logistics/deliveries',
            }
            action_url = url_map.get(trigger_type, '/app/automation/executions')
            cat = (
                Notification.Category.ORDER
                if trigger_type.startswith('order')
                else (Notification.Category.LOGISTICS if trigger_type.startswith('delivery') else Notification.Category.AUTOMATION)
            )
            _, log = push_internal_employee_notification(
                tenant=tenant,
                target_role_name=target_role,
                title=title,
                description=desc,
                category=cat,
                preference_category='order' if trigger_type.startswith('order') else 'system',
                action_url=action_url,
                source_event_type=trigger_type,
                source_entity_id=str(source_entity_id),
                source_document_number=source_reference,
                automation_execution_id=str(execution.id),
                actor_name=f'Automation ({rule.rule_code})',
            )
            refs.append(log.message_number)
            summary = f'Notified role "{target_role}" ({log.delivery_status}).'

        elif rule.action_type in (
            AutomationRule.ActionType.NOTIFY_CUSTOMER,
            AutomationRule.ActionType.NOTIFY_SUPPLIER,
        ):
            rec_type = 'customer' if rule.action_type == AutomationRule.ActionType.NOTIFY_CUSTOMER else 'supplier'
            rec_id = payload.get('customerId') if rec_type == 'customer' else payload.get('supplierId')
            if not rec_id:
                raise ValueError(f'Missing {rec_type}Id on event payload.')
            ch = str(cfg.get('channel') or 'whatsapp')
            if ch == 'in_app':
                ch = 'whatsapp'

            subject = f'Order Update: {source_reference or source_entity_id}'
            body = f'Update for reference {source_reference or source_entity_id}.'
            pref_cat = 'order'
            if trigger_type == 'order.dispatched':
                ord_num = payload.get('orderNumber') or source_reference
                shp_num = payload.get('shipmentNumber') or source_reference
                trk = payload.get('trackingReference') or ''
                subject = f'Shipment Dispatched: {ord_num}'
                body = f'Your order {ord_num} has been dispatched under {shp_num}{f" (Ref: {trk})" if trk else ""}.'
            elif trigger_type == 'delivery.completed':
                ord_num = payload.get('orderNumber') or source_reference
                shp_num = payload.get('shipmentNumber') or source_reference
                rec_name = payload.get('recipientName') or ''
                subject = f'Delivery Confirmed: {ord_num}'
                body = f'Shipment {shp_num} was delivered{f" and received by {rec_name}" if rec_name else ""}.'
            elif trigger_type == 'schedule.invoice_overdue':
                pref_cat = 'payment'
                subject = f'Payment Reminder: {source_reference or "Invoice"}'
                body = (
                    f'Friendly payment reminder: Invoice {source_reference or ""} '
                    f'was due on {payload.get("dueDate") or "its due date"}. Please contact accounts for settlement confirmation.'
                )

            log = dispatch_external_mock_communication(
                tenant=tenant,
                recipient_type=rec_type,
                recipient_id=rec_id,
                channel=ch,
                template_code=str(cfg.get('templateCode') or 'operational_update'),
                subject=subject,
                message_body=body,
                preference_category=pref_cat,
                source_event_type=trigger_type,
                source_entity_id=str(source_entity_id),
                source_document_number=source_reference,
                automation_execution_id=str(execution.id),
                actor_name=f'Automation ({rule.rule_code})',
            )
            refs.append(log.message_number)
            if log.delivery_status == 'failed':
                execution.failure_reason = log.failure_reason
                execution.status = (
                    AutomationExecution.Status.RETRYING
                    if execution.attempt_count <= execution.max_retries
                    else AutomationExecution.Status.FAILED
                )
                execution.next_retry_at = (
                    _retry_at(execution.attempt_count)
                    if execution.status == AutomationExecution.Status.RETRYING
                    else None
                )
                execution.generated_action_refs = list(dict.fromkeys(refs))
                execution.save()
                rule.last_triggered_at = timezone.now()
                if existing_execution is None:
                    rule.execution_count += 1
                rule.save(update_fields=['last_triggered_at', 'execution_count', 'updated_at'])
                return execution
            summary = f'{ch.upper()} ({log.delivery_status}): {log.failure_reason or log.message_number}'

        elif rule.action_type == AutomationRule.ActionType.CREATE_PURCHASE_REQUISITION:
            prod_id = payload.get('productId')
            wh_id = payload.get('warehouseId')
            prod = Product.objects.filter(id=prod_id, tenant=tenant).select_related('primary_unit', 'preferred_supplier').first()
            wh = Warehouse.objects.filter(id=wh_id, tenant=tenant).first()
            if prod is None or wh is None:
                raise ValueError('Low inventory trigger missing valid productId or warehouseId.')

            existing_req = (
                PurchaseRequisition.objects.filter(
                    tenant=tenant,
                    required_warehouse=wh,
                    items__product=prod,
                    status__in=[PurchaseRequisition.Status.DRAFT, PurchaseRequisition.Status.PENDING_APPROVAL],
                )
                .first()
            )
            if existing_req is not None:
                refs.append(existing_req.requisition_number)
                summary = f'Reused existing open requisition {existing_req.requisition_number} (duplicate PR prevented).'
            else:
                avail_qty = Decimal(str(payload.get('availableQuantity') or 0))
                reorder_qty = max(Decimal('10.000'), Decimal(str(prod.reorder_level)) * Decimal('2') - avail_qty)
                req_num = next_document_number(tenant, 'PR')
                reason = f'Auto-generated by rule {rule.rule_code}: stock ({avail_qty}) <= reorder ({prod.reorder_level}).'
                req = PurchaseRequisition.objects.create(
                    tenant=tenant,
                    requisition_number=req_num,
                    requested_by_name=f'Automation ({rule.rule_code})',
                    required_warehouse=wh,
                    requested_date=timezone.localdate(),
                    required_date=timezone.localdate() + timedelta(days=5),
                    priority=PurchaseRequisition.Priority.HIGH,
                    reason=reason,
                    status=PurchaseRequisition.Status.DRAFT,
                    activity_history=[
                        {
                            'id': 'act-auto-1',
                            'action': 'Auto-Created from Low Stock Rule',
                            'actorName': f'Automation ({rule.rule_code})',
                            'details': reason,
                            'createdAt': timezone.now().isoformat(),
                        }
                    ],
                )
                RequisitionItem.objects.create(
                    requisition=req,
                    product=prod,
                    product_name=prod.name,
                    sku=prod.sku,
                    unit_name=prod.primary_unit.short_name if prod.primary_unit else 'Unit',
                    requested_quantity=reorder_qty,
                    estimated_unit_cost=prod.purchase_price,
                    preferred_supplier=prod.preferred_supplier,
                )
                refs.append(req_num)
                push_internal_employee_notification(
                    tenant=tenant,
                    target_role_name='Purchase Manager',
                    title=f'Auto Purchase Requisition: {req_num}',
                    description=f'{prod.name} ({prod.sku}) dropped to {avail_qty} units in {wh.name}; drafted {req_num}.',
                    category=Notification.Category.AUTOMATION,
                    action_url='/app/purchasing/requisitions',
                    source_event_type=trigger_type,
                    source_entity_id=str(req.id),
                    source_document_number=req_num,
                    automation_execution_id=str(execution.id),
                    actor_name=f'Automation ({rule.rule_code})',
                )
                summary = f'Created draft Purchase Requisition {req_num} ({reorder_qty} units) and notified Purchase Manager.'

        elif rule.action_type == AutomationRule.ActionType.CREATE_CUSTOMER_FOLLOWUP:
            cust_id = payload.get('customerId')
            cust = Customer.objects.filter(id=cust_id, tenant=tenant).first()
            if cust is None:
                raise ValueError('Inactive customer trigger missing customerId.')
            existing_task = CustomerFollowUpTask.objects.filter(
                tenant=tenant, customer=cust, status=CustomerFollowUpTask.Status.OPEN
            ).first()
            if existing_task is not None:
                refs.append(existing_task.task_number)
                summary = f'Open follow-up task {existing_task.task_number} already exists for {cust.name}.'
            else:
                sales_emp = (
                    BusinessMembership.objects.filter(
                        tenant=tenant, status=BusinessMembership.Status.ACTIVE, role__name='Sales Executive'
                    )
                    .select_related('user')
                    .first()
                )
                inact_days = int(payload.get('inactivityDays') or 0)
                last_dt_raw = payload.get('lastOrderDate')
                last_dt = None
                if last_dt_raw:
                    try:
                        last_dt = date.fromisoformat(str(last_dt_raw)[:10])
                    except ValueError:
                        last_dt = None
                task_num = next_document_number(tenant, 'TSK')
                task = CustomerFollowUpTask.objects.create(
                    tenant=tenant,
                    task_number=task_num,
                    customer=cust,
                    assigned_employee=sales_emp,
                    assigned_employee_name=(
                        sales_emp.user.full_name or sales_emp.user.email if sales_emp else 'Sales Team'
                    ),
                    reason=f'Customer inactive for {inact_days}+ days (derived from latest order/invoice date).',
                    last_order_date=last_dt,
                    inactivity_days=inact_days,
                    status=CustomerFollowUpTask.Status.OPEN,
                    created_by_automation_rule_id=rule.id,
                )
                refs.append(task_num)
                push_internal_employee_notification(
                    tenant=tenant,
                    target_role_name='Sales Executive',
                    title=f'Customer Follow-Up Task: {cust.name}',
                    description=f'{task_num}: No orders recorded in {inact_days} days.',
                    category=Notification.Category.AUTOMATION,
                    action_url='/app/communications/history',
                    source_event_type=trigger_type,
                    source_entity_id=str(task.id),
                    source_document_number=task_num,
                    automation_execution_id=str(execution.id),
                    actor_name=f'Automation ({rule.rule_code})',
                )
                summary = f'Created follow-up task {task_num} for {cust.name}.'

        elif rule.action_type == AutomationRule.ActionType.UPDATE_ORDER_DELIVERY_STATUS:
            order_id = payload.get('salesOrderId')
            if order_id:
                so = SalesOrder.objects.filter(id=order_id, tenant=tenant).first()
                if so and so.status != SalesOrder.Status.DELIVERED:
                    so.status = SalesOrder.Status.DELIVERED
                    so.fulfilment_status = SalesOrder.FulfilmentStatus.DELIVERED
                    so.save(update_fields=['status', 'fulfilment_status', 'updated_at'])
                    refs.append(so.order_number)
            summary = f'Synchronized sales order delivery status for {source_reference or source_entity_id}.'

        execution.status = AutomationExecution.Status.SUCCEEDED
        execution.next_retry_at = None
        execution.completed_at = timezone.now()
        execution.outcome_summary = summary
        execution.generated_action_refs = list(dict.fromkeys(refs))
        execution.save()

    except Exception as exc:
        execution.failure_reason = str(exc) or 'Automation execution failed.'
        if execution.attempt_count <= execution.max_retries:
            execution.status = AutomationExecution.Status.RETRYING
            execution.next_retry_at = _retry_at(execution.attempt_count)
        else:
            execution.status = AutomationExecution.Status.FAILED
            execution.next_retry_at = None
        execution.generated_action_refs = list(dict.fromkeys(refs))
        execution.save()

    rule.last_triggered_at = timezone.now()
    if existing_execution is None:
        rule.execution_count += 1
    rule.save(update_fields=['last_triggered_at', 'execution_count', 'updated_at'])
    return execution


@transaction.atomic
def emit_domain_event(
    *,
    tenant: Tenant,
    event_type: str,
    entity_type: str,
    entity_id,
    entity_number: str = '',
    actor_user_id: str = '',
    actor_name: str = 'System',
    dedupe_key: str = '',
    correlation_id: str = '',
    causation_event_id: str = '',
    depth: int = 0,
    visited_rule_ids: set[str] | None = None,
    payload: dict | None = None,
) -> tuple[DomainEvent, list[AutomationExecution]]:
    today_iso = timezone.localdate().isoformat()
    event_key = f'{event_type}:{entity_type}:{entity_id}:{dedupe_key or today_iso}'
    corr = correlation_id or f'corr-{timezone.now().strftime("%Y%m%d%H%M%S")}-{str(entity_id)[:8]}'
    visited = visited_rule_ids if visited_rule_ids is not None else set()

    event, _ = DomainEvent.objects.get_or_create(
        tenant=tenant,
        event_key=event_key,
        defaults={
            'event_type': event_type,
            'entity_type': entity_type,
            'entity_id': str(entity_id),
            'entity_number': entity_number,
            'actor_user_id': str(actor_user_id or ''),
            'actor_name': actor_name,
            'correlation_id': corr,
            'causation_event_id': str(causation_event_id or ''),
            'payload': payload or {},
        },
    )

    if depth >= MAX_EVENT_RECURSION_DEPTH:
        return event, []

    rules = AutomationRule.objects.filter(
        tenant=tenant,
        enabled=True,
        trigger_mode=AutomationRule.TriggerMode.EVENT,
        trigger_type=event_type,
    )
    executions: list[AutomationExecution] = []
    ev_payload = payload or {}
    for rule in rules:
        r_id = str(rule.id)
        if r_id in visited:
            continue
        min_val = (rule.conditions or {}).get('minOrderValue')
        if min_val is not None:
            if float(ev_payload.get('orderTotal') or 0) < float(min_val):
                continue
        visited.add(r_id)
        exe = _execute_rule_for_source(
            tenant=tenant,
            rule=rule,
            trigger_type=event_type,
            event=event,
            correlation_id=event.correlation_id,
            idempotency_key=f'auto:{tenant.id}:{rule.id}:{event.event_key}',
            source_entity_type=entity_type,
            source_entity_id=str(entity_id),
            source_reference=entity_number,
            actor_name=actor_name,
            payload=ev_payload,
        )
        if exe is not None:
            executions.append(exe)
    return event, executions


@transaction.atomic
def run_scheduled_automations(
    *,
    tenant: Tenant,
    actor_name: str,
    as_of_date: date | None = None,
    rule_id=None,
) -> tuple[int, list[AutomationExecution]]:
    as_of = as_of_date or timezone.localdate()
    as_of_iso = as_of.isoformat()
    qs = AutomationRule.objects.filter(
        tenant=tenant,
        enabled=True,
        trigger_mode=AutomationRule.TriggerMode.SCHEDULED,
    )
    if rule_id:
        qs = qs.filter(id=rule_id)

    executions: list[AutomationExecution] = []
    eval_count = 0

    for rule in qs:
        eval_count += 1
        corr = f'sched-{as_of_iso}-{rule.rule_code}'
        grace_days = int((rule.conditions or {}).get('daysThreshold') or 0)

        if rule.trigger_type == 'schedule.invoice_overdue':
            overdue_invs = SalesInvoice.objects.filter(
                tenant=tenant,
                outstanding_amount__gt=Decimal('0.00'),
                status__in=[SalesInvoice.Status.ISSUED, SalesInvoice.Status.PARTIALLY_PAID, SalesInvoice.Status.OVERDUE],
                due_date__lt=as_of,
            ).select_related('customer')
            for inv in overdue_invs:
                ov_days = (as_of - inv.due_date).days
                if ov_days <= grace_days:
                    continue
                exe = _execute_rule_for_source(
                    tenant=tenant,
                    rule=rule,
                    trigger_type=rule.trigger_type,
                    event=None,
                    correlation_id=corr,
                    idempotency_key=f'sched:{tenant.id}:{rule.id}:inv:{inv.id}:{as_of_iso}',
                    source_entity_type='sales_invoice',
                    source_entity_id=str(inv.id),
                    source_reference=inv.invoice_number,
                    actor_name=actor_name,
                    payload={
                        'customerId': str(inv.customer_id),
                        'customerName': inv.customer.name,
                        'dueDate': inv.due_date.isoformat(),
                        'overdueDays': ov_days,
                    },
                )
                if exe:
                    executions.append(exe)

        elif rule.trigger_type == 'schedule.supplier_delivery_delayed':
            delayed_pos = PurchaseOrder.objects.filter(
                tenant=tenant,
                status__in=[
                    PurchaseOrder.Status.APPROVED,
                    PurchaseOrder.Status.SENT_TO_SUPPLIER,
                    PurchaseOrder.Status.CONFIRMED,
                    PurchaseOrder.Status.PARTIALLY_RECEIVED,
                ],
                expected_delivery_date__lt=as_of,
            ).select_related('supplier')
            for po in delayed_pos:
                if po.total_received_quantity >= po.total_ordered_quantity:
                    continue
                late_days = (as_of - po.expected_delivery_date).days
                if late_days <= grace_days:
                    continue
                exe = _execute_rule_for_source(
                    tenant=tenant,
                    rule=rule,
                    trigger_type=rule.trigger_type,
                    event=None,
                    correlation_id=corr,
                    idempotency_key=f'sched:{tenant.id}:{rule.id}:po:{po.id}:{as_of_iso}',
                    source_entity_type='purchase_order',
                    source_entity_id=str(po.id),
                    source_reference=po.po_number,
                    actor_name=actor_name,
                    payload={
                        'supplierId': str(po.supplier_id),
                        'supplierName': po.supplier.name,
                        'expectedDeliveryDate': po.expected_delivery_date.isoformat(),
                        'summary': f'PO {po.po_number} from {po.supplier.name} expected {po.expected_delivery_date} is overdue by {late_days} day(s).',
                    },
                )
                if exe:
                    executions.append(exe)

        elif rule.trigger_type == 'schedule.customer_inactive':
            threshold = int((rule.conditions or {}).get('daysThreshold') or 45)
            for cust in Customer.objects.filter(tenant=tenant, status='active'):
                last_order = (
                    SalesOrder.objects.filter(tenant=tenant, customer=cust)
                    .exclude(status=SalesOrder.Status.CANCELLED)
                    .order_by('-order_date')
                    .values_list('order_date', flat=True)
                    .first()
                )
                last_inv = (
                    SalesInvoice.objects.filter(tenant=tenant, customer=cust)
                    .exclude(status=SalesInvoice.Status.CANCELLED)
                    .order_by('-invoice_date')
                    .values_list('invoice_date', flat=True)
                    .first()
                )
                candidates = [cust.created_at.date()]
                if last_order:
                    candidates.append(last_order)
                if last_inv:
                    candidates.append(last_inv)
                latest = max(candidates)
                inactivity = max(0, (as_of - latest).days)
                if inactivity >= threshold:
                    exe = _execute_rule_for_source(
                        tenant=tenant,
                        rule=rule,
                        trigger_type=rule.trigger_type,
                        event=None,
                        correlation_id=corr,
                        idempotency_key=f'sched:{tenant.id}:{rule.id}:cust:{cust.id}:{as_of_iso[:7]}',
                        source_entity_type='customer',
                        source_entity_id=str(cust.id),
                        source_reference=cust.code,
                        actor_name=actor_name,
                        payload={
                            'customerId': str(cust.id),
                            'customerName': cust.name,
                            'lastOrderDate': latest.isoformat(),
                            'inactivityDays': inactivity,
                        },
                    )
                    if exe:
                        executions.append(exe)

        elif rule.trigger_type == 'schedule.low_inventory_scan':
            stocks = (
                InventoryStock.objects.filter(tenant=tenant, product__track_inventory=True, product__reorder_level__gt=0)
                .select_related('product', 'warehouse')
            )
            grouped: dict[tuple, dict] = {}
            for s in stocks:
                k = (s.product_id, s.warehouse_id)
                entry = grouped.setdefault(k, {'product': s.product, 'warehouse': s.warehouse, 'avail': Decimal('0.000')})
                entry['avail'] += s.available_quantity
            for (p_id, w_id), info in grouped.items():
                prod = info['product']
                wh = info['warehouse']
                if info['avail'] > Decimal(str(prod.reorder_level)):
                    continue
                exe = _execute_rule_for_source(
                    tenant=tenant,
                    rule=rule,
                    trigger_type=rule.trigger_type,
                    event=None,
                    correlation_id=corr,
                    idempotency_key=f'sched:{tenant.id}:{rule.id}:low:{p_id}:{w_id}:{as_of_iso}',
                    source_entity_type='inventory_stock',
                    source_entity_id=f'{p_id}:{w_id}',
                    source_reference=prod.sku,
                    actor_name=actor_name,
                    payload={
                        'productId': str(prod.id),
                        'warehouseId': str(wh.id),
                        'availableQuantity': float(info['avail']),
                    },
                )
                if exe:
                    executions.append(exe)

    return eval_count, executions


@transaction.atomic
def retry_automation_execution(tenant: Tenant, execution_id, actor_name: str) -> AutomationExecution:
    exe = AutomationExecution.objects.select_for_update(of=('self',)).filter(
        id=execution_id, tenant=tenant
    ).select_related('rule', 'event').first()
    if exe is None:
        raise AppBaseException('Automation execution not found.', code='EXECUTION_NOT_FOUND', status_code=404)
    if exe.status in (AutomationExecution.Status.SUCCEEDED, AutomationExecution.Status.CANCELLED):
        raise AppBaseException(
            f'Cannot retry execution already in status "{exe.status}".',
            code='EXECUTION_NOT_RETRYABLE',
            status_code=409,
        )
    if exe.attempt_count > exe.max_retries:
        raise AppBaseException(
            f'Maximum retry limit ({exe.max_retries}) reached.',
            code='MAX_RETRIES_EXCEEDED',
            status_code=400,
        )

    payload = exe.event.payload if exe.event else {
        'summary': f'Manual retry of {exe.execution_number} for {exe.source_reference or exe.source_entity_id}.'
    }
    return _execute_rule_for_source(
        tenant=tenant,
        rule=exe.rule,
        trigger_type=exe.trigger_type,
        event=exe.event,
        correlation_id=exe.correlation_id,
        idempotency_key=exe.idempotency_key,
        source_entity_type=exe.source_entity_type,
        source_entity_id=exe.source_entity_id,
        source_reference=exe.source_reference,
        actor_name=actor_name,
        payload=payload,
        existing_execution=exe,
    ) or exe


@transaction.atomic
def cancel_automation_execution(tenant: Tenant, execution_id, actor_name: str) -> AutomationExecution:
    exe = AutomationExecution.objects.select_for_update().filter(id=execution_id, tenant=tenant).first()
    if exe is None:
        raise AppBaseException('Automation execution not found.', code='EXECUTION_NOT_FOUND', status_code=404)
    if exe.status in (AutomationExecution.Status.SUCCEEDED, AutomationExecution.Status.CANCELLED):
        raise AppBaseException(
            f'Cannot cancel execution in status "{exe.status}".',
            code='EXECUTION_NOT_CANCELLABLE',
            status_code=409,
        )
    exe.status = AutomationExecution.Status.CANCELLED
    exe.next_retry_at = None
    exe.cancelled_at = timezone.now()
    exe.cancelled_by_name = actor_name
    exe.save(update_fields=['status', 'next_retry_at', 'cancelled_at', 'cancelled_by_name', 'updated_at'])
    return exe
