from decimal import Decimal

from rest_framework import serializers

from apps.core.serializers import StoredFileSerializer

from .models import (
    DeliveryRoute,
    DeliveryTask,
    DeliveryTaskItem,
    ShipmentTrackingEvent,
)


class DeliveryTaskItemSerializer(serializers.ModelSerializer):
    dispatched_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    delivered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)
    remaining_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, coerce_to_string=False)

    class Meta:
        model = DeliveryTaskItem
        fields = (
            'sales_order_item_id',
            'product_id',
            'product_name',
            'sku',
            'unit_name',
            'dispatched_quantity',
            'delivered_quantity',
            'remaining_quantity',
        )


class ShipmentTrackingEventSerializer(serializers.ModelSerializer):
    delivery_id = serializers.UUIDField(source='delivery_task_id', read_only=True)

    class Meta:
        model = ShipmentTrackingEvent
        fields = (
            'id',
            'tenant_id',
            'delivery_id',
            'dispatch_id',
            'shipment_number',
            'status',
            'checkpoint_location',
            'notes',
            'actor_name',
            'timestamp',
        )


class DeliveryTaskSerializer(serializers.ModelSerializer):
    dispatch_number = serializers.CharField(source='dispatch.dispatch_number', read_only=True)
    shipment_number = serializers.CharField(source='dispatch.shipment_number', read_only=True)
    challan_number = serializers.CharField(source='dispatch.challan_number', read_only=True)
    order_number = serializers.CharField(source='sales_order.order_number', read_only=True)
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    route_number = serializers.SerializerMethodField()
    items = DeliveryTaskItemSerializer(many=True, read_only=True)
    checkpoints = ShipmentTrackingEventSerializer(many=True, read_only=True)
    proof = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryTask
        fields = (
            'id',
            'tenant_id',
            'delivery_number',
            'dispatch_id',
            'dispatch_number',
            'shipment_number',
            'challan_number',
            'sales_order_id',
            'order_number',
            'customer_id',
            'customer_name',
            'delivery_address',
            'warehouse_id',
            'warehouse_name',
            'assigned_employee_id',
            'assigned_employee_name',
            'route_id',
            'route_number',
            'stop_sequence',
            'transporter_name',
            'vehicle_number',
            'tracking_reference',
            'scheduled_date',
            'time_window',
            'attempt_count',
            'status',
            'failure_reason',
            'notes',
            'completed_at',
            'cancelled_at',
            'items',
            'checkpoints',
            'proof',
            'created_at',
            'updated_at',
        )

    def get_route_number(self, obj: DeliveryTask) -> str | None:
        return obj.route.route_number if obj.route else None

    def get_proof(self, obj: DeliveryTask) -> dict | None:
        if not obj.proof_recipient_name:
            return None
        attachment = None
        if obj.proof_attachment_file:
            attachment = StoredFileSerializer(obj.proof_attachment_file).data
        elif obj.proof_attachment_meta:
            attachment = obj.proof_attachment_meta
        return {
            'id': f'pod-{obj.id}',
            'deliveryId': str(obj.id),
            'recipientName': obj.proof_recipient_name,
            'recipientPhoneMasked': obj.proof_recipient_phone_masked or None,
            'confirmationTime': obj.proof_confirmation_time.isoformat() if obj.proof_confirmation_time else None,
            'proofType': obj.proof_type,
            'notes': obj.proof_notes or None,
            'attachment': attachment,
            'recordedByEmployeeName': obj.proof_recorded_by_name,
            'createdAt': (obj.proof_confirmation_time or obj.updated_at).isoformat(),
        }


class CreateDeliveryTaskSerializer(serializers.Serializer):
    dispatch_id = serializers.UUIDField()
    assigned_employee_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    route_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    scheduled_date = serializers.DateField(required=False, allow_null=True, default=None)
    time_window = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')


class AssignDeliveryDriverSerializer(serializers.Serializer):
    employee_id = serializers.UUIDField()
    vehicle_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class DeliveryStatusTransitionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(
        choices=[
            ('out_for_delivery', 'Out for Delivery'),
            ('failed', 'Failed'),
            ('reschedule', 'Reschedule'),
            ('cancel', 'Cancel'),
        ]
    )
    reason = serializers.CharField(required=False, allow_blank=True, default='')
    scheduled_date = serializers.DateField(required=False, allow_null=True, default=None)
    time_window = serializers.CharField(max_length=80, required=False, allow_blank=True, default='')
    checkpoint_location = serializers.CharField(max_length=160, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class PartialDeliveryItemSerializer(serializers.Serializer):
    sales_order_item_id = serializers.UUIDField()
    delivered_quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal('0.000'))


class CompleteDeliverySerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=[('full', 'Full'), ('partial', 'Partial')], default='full')
    recipient_name = serializers.CharField(max_length=160)
    recipient_phone_masked = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')
    confirmation_time = serializers.DateTimeField(required=False, allow_null=True, default=None)
    proof_type = serializers.ChoiceField(
        choices=[
            ('signed_challan', 'Signed Challan'),
            ('photo_mock', 'Photo'),
            ('otp_mock', 'OTP'),
            ('signature_mock', 'Signature'),
        ],
        default='signed_challan',
    )
    checkpoint_location = serializers.CharField(max_length=160, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    attachment_file_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    attachment = serializers.JSONField(required=False, allow_null=True, default=None)
    item_deliveries = PartialDeliveryItemSerializer(many=True, required=False, default=list)
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')


class DeliveryRouteSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)
    delivery_ids = serializers.SerializerMethodField()
    total_stops = serializers.SerializerMethodField()
    completed_stops = serializers.SerializerMethodField()

    class Meta:
        model = DeliveryRoute
        fields = (
            'id',
            'tenant_id',
            'route_number',
            'route_name',
            'route_date',
            'warehouse_id',
            'warehouse_name',
            'driver_employee_id',
            'driver_employee_name',
            'vehicle_number',
            'status',
            'delivery_ids',
            'total_stops',
            'completed_stops',
            'notes',
            'created_at',
            'updated_at',
        )

    def get_delivery_ids(self, obj: DeliveryRoute) -> list[str]:
        return [str(t.id) for t in obj.deliveries.all().order_by('stop_sequence', 'created_at')]

    def get_total_stops(self, obj: DeliveryRoute) -> int:
        return obj.deliveries.count()

    def get_completed_stops(self, obj: DeliveryRoute) -> int:
        return obj.deliveries.filter(status=DeliveryTask.Status.DELIVERED).count()


class CreateRouteSerializer(serializers.Serializer):
    route_name = serializers.CharField(max_length=180)
    route_date = serializers.DateField()
    warehouse_id = serializers.UUIDField()
    driver_employee_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    vehicle_number = serializers.CharField(max_length=64, required=False, allow_blank=True, default='')
    delivery_ids = serializers.ListField(child=serializers.UUIDField(), required=False, default=list)
    notes = serializers.CharField(required=False, allow_blank=True, default='')
