from decimal import Decimal

from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


class DeliveryRoute(TimeStampedModel):
    class Status(models.TextChoices):
        PLANNED = 'planned', 'Planned'
        IN_PROGRESS = 'in_progress', 'In Progress'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='delivery_routes')
    route_number = models.CharField(max_length=64)
    route_name = models.CharField(max_length=180)
    route_date = models.DateField(default=timezone.localdate)
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    driver_employee = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True)
    driver_employee_name = models.CharField(max_length=160, blank=True, default='')
    vehicle_number = models.CharField(max_length=64, blank=True, default='')
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PLANNED, db_index=True)
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'logistics_delivery_route'
        ordering = ('-route_date', '-created_at')
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'route_number'], name='uq_log_route_tenant_num'),
        ]


class DeliveryTask(TimeStampedModel):
    class Status(models.TextChoices):
        PENDING_ASSIGNMENT = 'pending_assignment', 'Pending Assignment'
        ASSIGNED = 'assigned', 'Assigned'
        OUT_FOR_DELIVERY = 'out_for_delivery', 'Out for Delivery'
        PARTIALLY_DELIVERED = 'partially_delivered', 'Partially Delivered'
        RESCHEDULED = 'rescheduled', 'Rescheduled'
        FAILED = 'failed', 'Failed'
        DELIVERED = 'delivered', 'Delivered'
        CANCELLED = 'cancelled', 'Cancelled'

    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='delivery_tasks')
    delivery_number = models.CharField(max_length=64)
    dispatch = models.OneToOneField('sales.DispatchRecord', on_delete=models.PROTECT, related_name='delivery_task')
    sales_order = models.ForeignKey('sales.SalesOrder', on_delete=models.PROTECT, related_name='delivery_tasks')
    customer = models.ForeignKey('customers.Customer', on_delete=models.PROTECT, related_name='delivery_tasks')
    delivery_address = models.JSONField(default=dict)
    warehouse = models.ForeignKey('warehouses.Warehouse', on_delete=models.PROTECT)
    assigned_employee = models.ForeignKey('tenancy.BusinessMembership', on_delete=models.SET_NULL, null=True, blank=True, related_name='delivery_tasks')
    assigned_employee_name = models.CharField(max_length=160, blank=True, default='')
    route = models.ForeignKey(DeliveryRoute, on_delete=models.SET_NULL, null=True, blank=True, related_name='deliveries')
    stop_sequence = models.PositiveIntegerField(null=True, blank=True)
    transporter_name = models.CharField(max_length=160, blank=True, default='')
    vehicle_number = models.CharField(max_length=64, blank=True, default='')
    tracking_reference = models.CharField(max_length=120, blank=True, default='')
    scheduled_date = models.DateField(default=timezone.localdate)
    time_window = models.CharField(max_length=80, blank=True, default='')
    attempt_count = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=24, choices=Status.choices, default=Status.PENDING_ASSIGNMENT, db_index=True)
    failure_reason = models.TextField(blank=True, default='')
    notes = models.TextField(blank=True, default='')
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    # Proof of Delivery fields
    proof_recipient_name = models.CharField(max_length=160, blank=True, default='')
    proof_recipient_phone_masked = models.CharField(max_length=40, blank=True, default='')
    proof_confirmation_time = models.DateTimeField(null=True, blank=True)
    proof_type = models.CharField(max_length=32, blank=True, default='')
    proof_notes = models.TextField(blank=True, default='')
    proof_recorded_by_name = models.CharField(max_length=160, blank=True, default='')
    proof_attachment_file = models.ForeignKey('core.StoredFile', on_delete=models.SET_NULL, null=True, blank=True)
    proof_attachment_meta = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'logistics_delivery_task'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'delivery_number'], name='uq_log_deliv_tenant_num'),
        ]


class DeliveryTaskItem(TimeStampedModel):
    delivery_task = models.ForeignKey(DeliveryTask, on_delete=models.CASCADE, related_name='items')
    sales_order_item_id = models.UUIDField()
    product_id = models.UUIDField()
    product_name = models.CharField(max_length=220)
    sku = models.CharField(max_length=64)
    unit_name = models.CharField(max_length=64)
    dispatched_quantity = models.DecimalField(max_digits=14, decimal_places=3)
    delivered_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))
    remaining_quantity = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal('0.000'))

    class Meta:
        db_table = 'logistics_delivery_task_item'


class ShipmentTrackingEvent(TimeStampedModel):
    tenant = models.ForeignKey('tenancy.Tenant', on_delete=models.CASCADE, related_name='tracking_events')
    delivery_task = models.ForeignKey(DeliveryTask, on_delete=models.CASCADE, related_name='checkpoints')
    dispatch = models.ForeignKey('sales.DispatchRecord', on_delete=models.CASCADE, related_name='tracking_events')
    shipment_number = models.CharField(max_length=64, db_index=True)
    status = models.CharField(max_length=32)
    checkpoint_location = models.CharField(max_length=160)
    notes = models.TextField(blank=True, default='')
    actor_name = models.CharField(max_length=160)
    timestamp = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'logistics_tracking_event'
        ordering = ('timestamp',)
