from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.automation.services import emit_domain_event
from apps.core.models import StoredFile
from apps.core.services import check_or_store_idempotency, extract_idempotency_key, next_document_number
from apps.sales.models import DispatchRecord, SalesOrder
from apps.tenancy.models import BusinessMembership
from apps.warehouses.models import Warehouse
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission

from .models import (
    DeliveryRoute,
    DeliveryTask,
    DeliveryTaskItem,
    ShipmentTrackingEvent,
)
from .serializers import (
    AssignDeliveryDriverSerializer,
    CompleteDeliverySerializer,
    CreateDeliveryTaskSerializer,
    CreateRouteSerializer,
    DeliveryRouteSerializer,
    DeliveryStatusTransitionSerializer,
    DeliveryTaskSerializer,
    ShipmentTrackingEventSerializer,
)


def _select_task_qs(tenant):
    return (
        DeliveryTask.objects.filter(tenant=tenant)
        .select_related('dispatch', 'sales_order', 'customer', 'warehouse', 'route', 'proof_attachment_file')
        .prefetch_related('items', 'checkpoints')
    )


def _sync_order_delivered(tenant, task: DeliveryTask, actor, now_dt) -> None:
    actor_name = actor.full_name or actor.email
    dsp = DispatchRecord.objects.select_for_update().filter(id=task.dispatch_id, tenant=tenant).first()
    if dsp and dsp.status != DispatchRecord.Status.DELIVERED:
        dsp.status = DispatchRecord.Status.DELIVERED
        dsp.delivered_at = task.proof_confirmation_time or now_dt
        if task.proof_notes:
            dsp.delivery_notes = task.proof_notes
        dsp.save()

    so = SalesOrder.objects.select_for_update().filter(id=task.sales_order_id, tenant=tenant).prefetch_related('items').first()
    if so and so.status != SalesOrder.Status.DELIVERED:
        all_dispatched = all(i.dispatched_quantity >= i.quantity for i in so.items.all())
        all_delivered = not (
            DispatchRecord.objects.filter(tenant=tenant, sales_order=so)
            .exclude(status__in=[DispatchRecord.Status.CANCELLED, DispatchRecord.Status.DELIVERED])
            .exists()
        )
        if all_dispatched and all_delivered:
            so.status = SalesOrder.Status.DELIVERED
            so.fulfilment_status = SalesOrder.FulfilmentStatus.DELIVERED
            timeline = list(so.timeline or [])
            timeline.append(
                {
                    'id': f'tl-pod-{task.id}',
                    'type': 'delivered',
                    'label': 'Delivered (POD Confirmed)',
                    'actorName': actor_name,
                    'details': f'Completed delivery {task.delivery_number} ({task.dispatch.shipment_number}) received by {task.proof_recipient_name or "Customer"}.',
                    'timestamp': now_dt.isoformat(),
                }
            )
            so.timeline = timeline
            so.save(update_fields=['status', 'fulfilment_status', 'timeline', 'updated_at'])

    if task.route_id:
        route = DeliveryRoute.objects.select_for_update().filter(id=task.route_id, tenant=tenant).first()
        if route:
            total = route.deliveries.count()
            done = route.deliveries.filter(status=DeliveryTask.Status.DELIVERED).count()
            if total > 0 and done >= total and route.status != DeliveryRoute.Status.COMPLETED:
                route.status = DeliveryRoute.Status.COMPLETED
                route.save(update_fields=['status', 'updated_at'])


class DeliveryTaskListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('logistics.view',), 'POST': ('logistics.assign_driver',)}
    pagination_class = None

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_deliveries_list',
        parameters=[
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('assignedEmployeeId', str, required=False),
            OpenApiParameter('search', str, required=False),
        ],
        responses={200: DeliveryTaskSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = _select_task_qs(request.tenant)
        st_f = (request.query_params.get('status') or 'all').strip()
        emp_id = (request.query_params.get('assignedEmployeeId') or 'all').strip()
        search = (request.query_params.get('search') or '').strip()

        if st_f and st_f != 'all':
            qs = qs.filter(status=st_f)
        if emp_id and emp_id != 'all':
            qs = qs.filter(assigned_employee_id=emp_id)
        if search:
            qs = qs.filter(
                Q(delivery_number__icontains=search)
                | Q(dispatch__shipment_number__icontains=search)
                | Q(sales_order__order_number__icontains=search)
                | Q(customer__name__icontains=search)
                | Q(assigned_employee_name__icontains=search)
            )
        return Response(DeliveryTaskSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_deliveries_create',
        request=CreateDeliveryTaskSerializer,
        responses={201: DeliveryTaskSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateDeliveryTaskSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            dsp = (
                DispatchRecord.objects.select_for_update()
                .filter(id=data['dispatch_id'], tenant=request.tenant)
                .select_related('sales_order', 'customer', 'warehouse')
                .prefetch_related('items__sales_order_item')
                .first()
            )
            if dsp is None:
                raise AppBaseException('Selected dispatch/shipment does not belong to this business.', code='DISPATCH_NOT_FOUND', status_code=404)
            if dsp.status not in (
                DispatchRecord.Status.DISPATCHED,
                DispatchRecord.Status.IN_TRANSIT,
                DispatchRecord.Status.READY_FOR_DISPATCH,
            ):
                raise AppBaseException(
                    f'Cannot create delivery task from shipment in "{dsp.status}" status.',
                    code='DISPATCH_INELIGIBLE',
                    status_code=400,
                )

            existing = DeliveryTask.objects.filter(
                tenant=request.tenant, dispatch=dsp
            ).exclude(status=DeliveryTask.Status.CANCELLED).first()
            if existing is not None:
                raise AppBaseException(
                    f'Shipment {dsp.shipment_number} already has active delivery task {existing.delivery_number}.',
                    code='DELIVERY_TASK_EXISTS',
                    status_code=409,
                )

            emp_id = data.get('assigned_employee_id') or dsp.delivery_employee_id
            emp = None
            if emp_id:
                emp = BusinessMembership.objects.filter(id=emp_id, tenant=request.tenant).select_related('user').first()
                if data.get('assigned_employee_id') and emp is None:
                    raise AppBaseException('Assigned driver must belong to the active business.', code='EMPLOYEE_NOT_FOUND', status_code=404)
                if emp and emp.status != BusinessMembership.Status.ACTIVE:
                    raise AppBaseException('Cannot assign an inactive employee to a delivery task.', code='INACTIVE_DRIVER', status_code=400)

            route = None
            if data.get('route_id'):
                route = DeliveryRoute.objects.filter(id=data['route_id'], tenant=request.tenant).first()
                if route is None:
                    raise AppBaseException('Selected route does not belong to this business.', code='ROUTE_NOT_FOUND', status_code=404)

            emp_name = (emp.user.full_name or emp.user.email) if emp else ''
            if emp:
                dsp.delivery_employee_id = emp.id
                dsp.delivery_employee_name = emp_name
                dsp.save(update_fields=['delivery_employee_id', 'delivery_employee_name', 'updated_at'])

            dlv_status = (
                DeliveryTask.Status.ASSIGNED if emp else DeliveryTask.Status.PENDING_ASSIGNMENT
            )
            dlv = DeliveryTask.objects.create(
                tenant=request.tenant,
                delivery_number=next_document_number(request.tenant, 'DLV'),
                dispatch=dsp,
                sales_order=dsp.sales_order,
                customer=dsp.customer,
                delivery_address=dsp.delivery_address or {},
                warehouse=dsp.warehouse,
                assigned_employee=emp,
                assigned_employee_name=emp_name,
                route=route,
                stop_sequence=(route.deliveries.count() + 1) if route else None,
                transporter_name=dsp.transporter_name,
                vehicle_number=dsp.vehicle_number,
                tracking_reference=dsp.tracking_reference or dsp.shipment_number,
                scheduled_date=data.get('scheduled_date') or dsp.dispatch_date,
                time_window=data.get('time_window', '').strip(),
                status=dlv_status,
                notes=data.get('notes', '').strip(),
            )
            for item in dsp.items.all():
                DeliveryTaskItem.objects.create(
                    delivery_task=dlv,
                    sales_order_item_id=item.sales_order_item_id,
                    product_id=item.product_id,
                    product_name=item.product_name,
                    sku=item.sku,
                    unit_name=item.unit_name,
                    dispatched_quantity=item.dispatch_quantity,
                    delivered_quantity=Decimal('0.000'),
                    remaining_quantity=item.dispatch_quantity,
                )
            ShipmentTrackingEvent.objects.create(
                tenant=request.tenant,
                delivery_task=dlv,
                dispatch=dsp,
                shipment_number=dsp.shipment_number,
                status=dlv.status,
                checkpoint_location=dsp.warehouse.name,
                notes=dlv.notes or (f'Assigned to {emp_name}.' if emp else 'Delivery task queued.'),
                actor_name=request.user.full_name or request.user.email,
            )
            refreshed = _select_task_qs(request.tenant).get(id=dlv.id)
            return status.HTTP_201_CREATED, DeliveryTaskSerializer(refreshed).data

        st_code, payload = check_or_store_idempotency(
            tenant_id=request.tenant.id,
            endpoint='logistics_dlv_create',
            key=idem_key,
            fn=_execute,
        )
        return Response(payload, status=st_code)


class DeliveryTaskDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.view',)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_deliveries_retrieve',
        responses={200: DeliveryTaskSerializer},
    )
    def get(self, request: Request, tenant_id: str, delivery_id: str) -> Response:
        task = _select_task_qs(request.tenant).filter(id=delivery_id).first()
        if task is None:
            raise AppBaseException('Delivery task not found.', code='DELIVERY_NOT_FOUND', status_code=404)
        return Response(DeliveryTaskSerializer(task).data, status=status.HTTP_200_OK)


class DeliveryTaskAssignView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.assign_driver',)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_deliveries_assign',
        request=AssignDeliveryDriverSerializer,
        responses={200: DeliveryTaskSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, delivery_id: str) -> Response:
        task = (
            DeliveryTask.objects.select_for_update(of=('self',))
            .filter(id=delivery_id, tenant=request.tenant)
            .select_related('dispatch', 'warehouse')
            .first()
        )
        if task is None:
            raise AppBaseException('Delivery task not found.', code='DELIVERY_NOT_FOUND', status_code=404)
        if task.status in (DeliveryTask.Status.DELIVERED, DeliveryTask.Status.CANCELLED):
            raise AppBaseException(f'Cannot assign driver to delivery already in status "{task.status}".', code='DELIVERY_IMMUTABLE', status_code=409)

        serializer = AssignDeliveryDriverSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        emp = BusinessMembership.objects.filter(id=data['employee_id'], tenant=request.tenant).select_related('user').first()
        if emp is None:
            raise AppBaseException('Selected driver does not belong to this business.', code='EMPLOYEE_NOT_FOUND', status_code=404)
        if emp.status != BusinessMembership.Status.ACTIVE:
            raise AppBaseException('Inactive employees cannot be assigned deliveries.', code='INACTIVE_DRIVER', status_code=400)

        emp_name = emp.user.full_name or emp.user.email
        task.assigned_employee = emp
        task.assigned_employee_name = emp_name
        if data.get('vehicle_number'):
            task.vehicle_number = data['vehicle_number'].strip().upper()
        if task.status == DeliveryTask.Status.PENDING_ASSIGNMENT:
            task.status = DeliveryTask.Status.ASSIGNED
        task.save()

        dsp = task.dispatch
        dsp.delivery_employee_id = emp.id
        dsp.delivery_employee_name = emp_name
        if task.vehicle_number:
            dsp.vehicle_number = task.vehicle_number
        dsp.save(update_fields=['delivery_employee_id', 'delivery_employee_name', 'vehicle_number', 'updated_at'])

        ShipmentTrackingEvent.objects.create(
            tenant=request.tenant,
            delivery_task=task,
            dispatch=dsp,
            shipment_number=dsp.shipment_number,
            status=task.status,
            checkpoint_location=task.warehouse.name,
            notes=data.get('notes', '').strip() or f'Assigned driver {emp_name}.',
            actor_name=request.user.full_name or request.user.email,
        )
        return Response(DeliveryTaskSerializer(_select_task_qs(request.tenant).get(id=task.id)).data, status=status.HTTP_200_OK)


class DeliveryTaskStatusView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.update_delivery',)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_deliveries_status_action',
        request=DeliveryStatusTransitionSerializer,
        responses={200: DeliveryTaskSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, delivery_id: str) -> Response:
        task = (
            DeliveryTask.objects.select_for_update(of=('self',))
            .filter(id=delivery_id, tenant=request.tenant)
            .select_related('dispatch', 'customer', 'sales_order', 'warehouse')
            .first()
        )
        if task is None:
            raise AppBaseException('Delivery task not found.', code='DELIVERY_NOT_FOUND', status_code=404)

        serializer = DeliveryStatusTransitionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        act = data['action']
        dsp = task.dispatch
        actor_name = request.user.full_name or request.user.email

        if act == 'out_for_delivery':
            if task.status not in (
                DeliveryTask.Status.ASSIGNED,
                DeliveryTask.Status.RESCHEDULED,
                DeliveryTask.Status.PARTIALLY_DELIVERED,
            ):
                raise AppBaseException(f'Cannot mark Out for Delivery from "{task.status}" without an assigned driver.', code='INVALID_TRANSITION', status_code=400)
            if task.assigned_employee_id is None:
                raise AppBaseException('Assign an active driver before dispatch transit.', code='DRIVER_REQUIRED', status_code=400)
            if not dsp.stock_deducted:
                raise AppBaseException('Dispatch shipment first in Fulfilment so stock is deducted before final delivery.', code='DISPATCH_NOT_POSTED', status_code=400)
            if dsp.status == DispatchRecord.Status.DISPATCHED:
                dsp.status = DispatchRecord.Status.IN_TRANSIT
                dsp.save(update_fields=['status', 'updated_at'])
            task.status = DeliveryTask.Status.OUT_FOR_DELIVERY
            task.attempt_count += 1
        elif act == 'failed':
            if task.status not in (
                DeliveryTask.Status.ASSIGNED,
                DeliveryTask.Status.OUT_FOR_DELIVERY,
                DeliveryTask.Status.PARTIALLY_DELIVERED,
                DeliveryTask.Status.RESCHEDULED,
            ):
                raise AppBaseException(f'Cannot mark Failed from "{task.status}".', code='INVALID_TRANSITION', status_code=400)
            if not data.get('reason', '').strip():
                raise AppBaseException('Provide a reason for the failed delivery attempt.', code='FAILURE_REASON_REQUIRED', status_code=400)
            task.status = DeliveryTask.Status.FAILED
            task.attempt_count = max(1, task.attempt_count)
            task.failure_reason = data['reason'].strip()
        elif act == 'reschedule':
            if task.status not in (
                DeliveryTask.Status.FAILED,
                DeliveryTask.Status.PARTIALLY_DELIVERED,
                DeliveryTask.Status.ASSIGNED,
                DeliveryTask.Status.RESCHEDULED,
            ):
                raise AppBaseException(f'Cannot reschedule delivery in "{task.status}" status.', code='INVALID_TRANSITION', status_code=400)
            if not data.get('scheduled_date'):
                raise AppBaseException('Provide a rescheduled delivery date.', code='SCHEDULE_DATE_REQUIRED', status_code=400)
            task.status = DeliveryTask.Status.RESCHEDULED
            task.scheduled_date = data['scheduled_date']
            if data.get('time_window'):
                task.time_window = data['time_window'].strip()
            task.failure_reason = ''
        elif act == 'cancel':
            if task.status in (DeliveryTask.Status.DELIVERED, DeliveryTask.Status.CANCELLED):
                raise AppBaseException(f'Delivery in status "{task.status}" cannot be cancelled.', code='DELIVERY_IMMUTABLE', status_code=409)
            task.status = DeliveryTask.Status.CANCELLED
            task.cancelled_at = timezone.now()

        task.save()
        city = (task.delivery_address or {}).get('city') or task.warehouse.name
        ShipmentTrackingEvent.objects.create(
            tenant=request.tenant,
            delivery_task=task,
            dispatch=dsp,
            shipment_number=dsp.shipment_number,
            status=task.status,
            checkpoint_location=data.get('checkpoint_location', '').strip() or city,
            notes=data.get('notes', '').strip() or data.get('reason', '').strip() or f'Status transitioned to {task.status.replace("_", " ")}.',
            actor_name=actor_name,
        )

        if act == 'failed':
            emit_domain_event(
                tenant=request.tenant,
                event_type='delivery.failed',
                entity_type='delivery',
                entity_id=task.id,
                entity_number=task.delivery_number,
                actor_user_id=str(request.user.id),
                actor_name=actor_name,
                dedupe_key=f'{task.attempt_count}:{timezone.localdate().isoformat()}',
                payload={
                    'customerId': str(task.customer_id),
                    'customerName': task.customer.name,
                    'shipmentNumber': dsp.shipment_number,
                    'orderNumber': task.sales_order.order_number,
                    'summary': f'Delivery {task.delivery_number} failed: {task.failure_reason}',
                },
            )

        return Response(DeliveryTaskSerializer(_select_task_qs(request.tenant).get(id=task.id)).data, status=status.HTTP_200_OK)


class DeliveryTaskCompleteView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.update_delivery',)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_deliveries_complete_pod',
        request=CompleteDeliverySerializer,
        responses={200: DeliveryTaskSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, delivery_id: str) -> Response:
        serializer = CompleteDeliverySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = extract_idempotency_key(request, data)

        def _execute() -> tuple[int, dict]:
            task = (
                DeliveryTask.objects.select_for_update(of=('self',))
                .filter(id=delivery_id, tenant=request.tenant)
                .select_related('dispatch', 'customer', 'sales_order', 'warehouse')
                .prefetch_related('items')
                .first()
            )
            if task is None:
                raise AppBaseException('Delivery task not found.', code='DELIVERY_NOT_FOUND', status_code=404)
            if task.status == DeliveryTask.Status.DELIVERED:
                raise AppBaseException(f'Delivery {task.delivery_number} was already completed with proof of delivery.', code='DELIVERY_ALREADY_COMPLETED', status_code=409)
            if task.status in (DeliveryTask.Status.CANCELLED, DeliveryTask.Status.PENDING_ASSIGNMENT):
                raise AppBaseException(f'Cannot record POD for delivery in "{task.status}" status.', code='INVALID_TRANSITION', status_code=400)

            dsp = task.dispatch
            if not dsp.stock_deducted:
                raise AppBaseException('Shipment must be physically dispatched before completing delivery.', code='DISPATCH_NOT_POSTED', status_code=400)

            items_map = {str(it.sales_order_item_id): it for it in task.items.all()}
            if data['mode'] == 'partial':
                upd_rows = data.get('item_deliveries') or []
                if not upd_rows:
                    raise AppBaseException('Specify delivered quantities for partial delivery.', code='PARTIAL_ITEMS_REQUIRED', status_code=400)
                delivered_now = Decimal('0.000')
                for row in upd_rows:
                    line = items_map.get(str(row['sales_order_item_id']))
                    if line is None:
                        raise AppBaseException('Delivery item not found.', code='DELIVERY_ITEM_NOT_FOUND', status_code=404)
                    qty = Decimal(str(row['delivered_quantity']))
                    if line.delivered_quantity + qty > line.dispatched_quantity:
                        raise AppBaseException(f'{line.product_name}: delivered total exceeds dispatched qty.', code='DELIVERY_QTY_EXCEEDED', status_code=400)
                    line.delivered_quantity += qty
                    line.remaining_quantity = max(Decimal('0.000'), line.dispatched_quantity - line.delivered_quantity)
                    line.save(update_fields=['delivered_quantity', 'remaining_quantity', 'updated_at'])
                    delivered_now += qty
                if delivered_now <= Decimal('0.000'):
                    raise AppBaseException('Enter delivered quantity greater than zero.', code='ZERO_DELIVERED_QTY', status_code=400)
            else:
                for line in items_map.values():
                    line.delivered_quantity = line.dispatched_quantity
                    line.remaining_quantity = Decimal('0.000')
                    line.save(update_fields=['delivered_quantity', 'remaining_quantity', 'updated_at'])

            stored_file = None
            if data.get('attachment_file_id'):
                stored_file = StoredFile.objects.filter(id=data['attachment_file_id'], tenant=request.tenant).first()
                if stored_file is None:
                    raise AppBaseException('POD attachment file not found in this business.', code='FILE_NOT_FOUND', status_code=404)

            all_done = all(it.remaining_quantity == Decimal('0.000') for it in items_map.values())
            now_dt = timezone.now()
            conf_dt = data.get('confirmation_time') or now_dt
            actor_name = request.user.full_name or request.user.email

            task.status = DeliveryTask.Status.DELIVERED if all_done else DeliveryTask.Status.PARTIALLY_DELIVERED
            task.attempt_count = max(1, task.attempt_count)
            task.proof_recipient_name = data['recipient_name'].strip()
            task.proof_recipient_phone_masked = data.get('recipient_phone_masked', '').strip()
            task.proof_confirmation_time = conf_dt
            task.proof_type = data['proof_type']
            task.proof_notes = data.get('notes', '').strip()
            task.proof_recorded_by_name = actor_name
            task.proof_attachment_file = stored_file
            task.proof_attachment_meta = data.get('attachment') or {}
            if all_done:
                task.completed_at = conf_dt
            task.save()

            addr = task.delivery_address or {}
            loc = data.get('checkpoint_location', '').strip() or f'{addr.get("addressLine1", "")}, {addr.get("city", task.warehouse.name)}'.strip(', ')
            ShipmentTrackingEvent.objects.create(
                tenant=request.tenant,
                delivery_task=task,
                dispatch=dsp,
                shipment_number=dsp.shipment_number,
                status=task.status,
                checkpoint_location=loc,
                notes=task.proof_notes or f'{"Full POD" if all_done else "Partial delivery"} confirmed by {task.proof_recipient_name}.',
                actor_name=actor_name,
                timestamp=conf_dt,
            )

            if all_done:
                _sync_order_delivered(request.tenant, task, request.user, now_dt)
                emit_domain_event(
                    tenant=request.tenant,
                    event_type='delivery.completed',
                    entity_type='delivery',
                    entity_id=task.id,
                    entity_number=task.delivery_number,
                    actor_user_id=str(request.user.id),
                    actor_name=actor_name,
                    dedupe_key='completed',
                    payload={
                        'customerId': str(task.customer_id),
                        'customerName': task.customer.name,
                        'salesOrderId': str(task.sales_order_id),
                        'orderNumber': task.sales_order.order_number,
                        'shipmentNumber': dsp.shipment_number,
                        'recipientName': task.proof_recipient_name,
                    },
                )

            return status.HTTP_200_OK, DeliveryTaskSerializer(_select_task_qs(request.tenant).get(id=task.id)).data

        st_code, payload = check_or_store_idempotency(
            tenant_id=request.tenant.id,
            endpoint=f'logistics_dlv_complete_{delivery_id}',
            key=idem_key,
            fn=_execute,
        )
        return Response(payload, status=st_code)


class DeliveryRouteListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('logistics.view',), 'POST': ('logistics.manage_routes',)}
    pagination_class = None

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_routes_list',
        responses={200: DeliveryRouteSerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = DeliveryRoute.objects.filter(tenant=request.tenant).select_related('warehouse').prefetch_related('deliveries')
        return Response(DeliveryRouteSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_routes_create',
        request=CreateRouteSerializer,
        responses={201: DeliveryRouteSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        serializer = CreateRouteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        wh = Warehouse.objects.filter(id=data['warehouse_id'], tenant=request.tenant).first()
        if wh is None:
            raise AppBaseException('Origin warehouse not found.', code='WAREHOUSE_NOT_FOUND', status_code=404)

        emp = None
        if data.get('driver_employee_id'):
            emp = BusinessMembership.objects.filter(
                id=data['driver_employee_id'], tenant=request.tenant, status=BusinessMembership.Status.ACTIVE
            ).select_related('user').first()
            if emp is None:
                raise AppBaseException('Selected active driver does not belong to this business.', code='EMPLOYEE_NOT_FOUND', status_code=404)

        tasks = []
        for dlv_id in data.get('delivery_ids') or []:
            t = DeliveryTask.objects.select_for_update().filter(id=dlv_id, tenant=request.tenant).first()
            if t is None:
                raise AppBaseException(f'Delivery task {dlv_id} does not belong to this business.', code='DELIVERY_NOT_FOUND', status_code=404)
            tasks.append(t)

        emp_name = (emp.user.full_name or emp.user.email) if emp else ''
        route = DeliveryRoute.objects.create(
            tenant=request.tenant,
            route_number=next_document_number(request.tenant, 'RTE', data['route_date']),
            route_name=data['route_name'].strip(),
            route_date=data['route_date'],
            warehouse=wh,
            driver_employee=emp,
            driver_employee_name=emp_name,
            vehicle_number=data.get('vehicle_number', '').strip().upper(),
            status=DeliveryRoute.Status.PLANNED,
            notes=data.get('notes', '').strip(),
        )
        for idx, t in enumerate(tasks, start=1):
            t.route = route
            t.stop_sequence = idx
            if emp and t.assigned_employee_id is None:
                t.assigned_employee = emp
                t.assigned_employee_name = emp_name
                if t.status == DeliveryTask.Status.PENDING_ASSIGNMENT:
                    t.status = DeliveryTask.Status.ASSIGNED
            t.save()

        refreshed = DeliveryRoute.objects.filter(id=route.id).select_related('warehouse').prefetch_related('deliveries').get()
        return Response(DeliveryRouteSerializer(refreshed).data, status=status.HTTP_201_CREATED)


class DeliveryRouteActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.manage_routes',)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_route_action',
        request=OpenApiTypes.OBJECT,
        responses={200: DeliveryRouteSerializer},
    )
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, route_id: str, action: str) -> Response:
        route = DeliveryRoute.objects.select_for_update().filter(id=route_id, tenant=request.tenant).first()
        if route is None:
            raise AppBaseException('Route not found.', code='ROUTE_NOT_FOUND', status_code=404)
        if action == 'start':
            if route.status != DeliveryRoute.Status.PLANNED:
                raise AppBaseException('Only planned routes can be started.', code='INVALID_TRANSITION', status_code=400)
            route.status = DeliveryRoute.Status.IN_PROGRESS
        elif action == 'complete':
            if route.status not in (DeliveryRoute.Status.PLANNED, DeliveryRoute.Status.IN_PROGRESS):
                raise AppBaseException('Route cannot be completed.', code='INVALID_TRANSITION', status_code=400)
            route.status = DeliveryRoute.Status.COMPLETED
        elif action == 'cancel':
            if route.status == DeliveryRoute.Status.COMPLETED:
                raise AppBaseException('Completed routes cannot be cancelled.', code='ROUTE_COMPLETED', status_code=409)
            route.status = DeliveryRoute.Status.CANCELLED
        else:
            raise AppBaseException(f'Unsupported route action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        route.save(update_fields=['status', 'updated_at'])
        refreshed = DeliveryRoute.objects.filter(id=route.id).select_related('warehouse').prefetch_related('deliveries').get()
        return Response(DeliveryRouteSerializer(refreshed).data, status=status.HTTP_200_OK)


class DeliveryStaffListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.view',)
    pagination_class = None

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_drivers_list',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        tasks = list(DeliveryTask.objects.filter(tenant=request.tenant))
        assigned_ids = {t.assigned_employee_id for t in tasks if t.assigned_employee_id}
        members = (
            BusinessMembership.objects.filter(tenant=request.tenant)
            .select_related('user', 'role', 'branch')
            .filter(
                Q(role__name='Delivery Staff')
                | Q(role__role_permissions__permission__code='logistics.update_delivery')
                | Q(id__in=assigned_ids)
            )
            .distinct()
        )
        rows = []
        for m in members:
            emp_tasks = [t for t in tasks if t.assigned_employee_id == m.id]
            rows.append(
                {
                    'employee_id': str(m.id),
                    'user_id': str(m.user_id),
                    'full_name': m.user.full_name or m.user.email,
                    'phone': m.user.phone or '',
                    'email': m.user.email,
                    'role_name': m.role.name if m.role else 'Employee',
                    'branch_name': m.branch.name if m.branch else '',
                    'status': m.status,
                    'assigned_count': sum(1 for t in emp_tasks if t.status in ('assigned', 'rescheduled')),
                    'out_for_delivery_count': sum(1 for t in emp_tasks if t.status in ('out_for_delivery', 'partially_delivered')),
                    'delivered_count': sum(1 for t in emp_tasks if t.status == 'delivered'),
                    'failed_count': sum(1 for t in emp_tasks if t.status == 'failed'),
                }
            )
        return Response(rows, status=status.HTTP_200_OK)


class ShipmentTrackingView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('logistics.view',)

    @extend_schema(
        tags=['Logistics'],
        operation_id='tenants_logistics_tracking_retrieve',
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str, tracking_ref: str) -> Response:
        q = tracking_ref.strip()
        task = (
            _select_task_qs(request.tenant)
            .filter(
                Q(dispatch__shipment_number__iexact=q)
                | Q(delivery_number__iexact=q)
                | Q(tracking_reference__iexact=q)
                | Q(sales_order__order_number__iexact=q)
            )
            .first()
        )
        if task is not None:
            return Response(
                {
                    'shipment_number': task.dispatch.shipment_number,
                    'order_number': task.sales_order.order_number,
                    'customer_name': task.customer.name,
                    'status': task.status,
                    'assigned_driver': task.assigned_employee_name or None,
                    'vehicle_number': task.vehicle_number or None,
                    'checkpoints': ShipmentTrackingEventSerializer(task.checkpoints.all(), many=True).data,
                },
                status=status.HTTP_200_OK,
            )

        dsp = (
            DispatchRecord.objects.filter(tenant=request.tenant)
            .filter(
                Q(shipment_number__iexact=q)
                | Q(dispatch_number__iexact=q)
                | Q(sales_order__order_number__iexact=q)
            )
            .select_related('sales_order', 'customer', 'warehouse')
            .first()
        )
        if dsp is None:
            raise AppBaseException('No shipment or delivery task matches that reference.', code='TRACKING_NOT_FOUND', status_code=404)

        return Response(
            {
                'shipment_number': dsp.shipment_number,
                'order_number': dsp.sales_order.order_number,
                'customer_name': dsp.customer.name,
                'status': dsp.status,
                'assigned_driver': dsp.delivery_employee_name or None,
                'vehicle_number': dsp.vehicle_number or None,
                'checkpoints': [
                    {
                        'id': f'trk-dsp-{dsp.id}',
                        'tenant_id': str(request.tenant.id),
                        'delivery_id': '',
                        'dispatch_id': str(dsp.id),
                        'shipment_number': dsp.shipment_number,
                        'status': 'delivered' if dsp.status == DispatchRecord.Status.DELIVERED else 'dispatched',
                        'checkpoint_location': dsp.warehouse.name,
                        'notes': dsp.delivery_notes or f'Fulfilment shipment {dsp.shipment_number} ({dsp.status}).',
                        'actor_name': dsp.delivery_employee_name or 'Warehouse',
                        'timestamp': (dsp.delivered_at or dsp.stock_deducted_at or dsp.created_at).isoformat(),
                    }
                ],
            },
            status=status.HTTP_200_OK,
        )
