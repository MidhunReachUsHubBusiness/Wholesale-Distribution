from rest_framework import serializers

from apps.tenancy.models import BusinessMembership

from .models import StorageLocation, Warehouse

VALID_PARENT_LEVEL = {
    StorageLocation.Level.ZONE: None,
    StorageLocation.Level.RACK: StorageLocation.Level.ZONE,
    StorageLocation.Level.SHELF: StorageLocation.Level.RACK,
    StorageLocation.Level.BIN: StorageLocation.Level.SHELF,
}


class StorageLocationSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.CharField(source='warehouse.name', read_only=True)

    class Meta:
        model = StorageLocation
        fields = (
            'id',
            'tenant_id',
            'warehouse_id',
            'warehouse_name',
            'parent_id',
            'level',
            'name',
            'code',
            'capacity_notes',
            'status',
            'full_path',
            'created_at',
        )


class StorageLocationWriteSerializer(serializers.Serializer):
    warehouse_id = serializers.UUIDField(required=False)
    parent_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    level = serializers.ChoiceField(choices=StorageLocation.Level.choices)
    name = serializers.CharField(max_length=120)
    code = serializers.CharField(max_length=40)
    capacity_notes = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    status = serializers.ChoiceField(
        choices=StorageLocation.Status.choices,
        default=StorageLocation.Status.ACTIVE,
    )


class WarehouseAddressSerializer(serializers.Serializer):
    address_line1 = serializers.CharField()
    address_line2 = serializers.CharField(required=False, allow_blank=True)
    city = serializers.CharField()
    district = serializers.CharField(required=False, allow_blank=True)
    state = serializers.CharField()
    postal_code = serializers.CharField()
    country = serializers.CharField()


class WarehouseSerializer(serializers.ModelSerializer):
    type = serializers.CharField(source='warehouse_type', read_only=True)
    address = serializers.SerializerMethodField()
    manager_employee_id = serializers.UUIDField(source='manager_employee.id', read_only=True, allow_null=True)
    manager_name = serializers.SerializerMethodField()
    assigned_employee_ids = serializers.SerializerMethodField()
    location_count = serializers.SerializerMethodField()
    tracked_product_count = serializers.SerializerMethodField()

    class Meta:
        model = Warehouse
        fields = (
            'id',
            'tenant_id',
            'name',
            'code',
            'type',
            'description',
            'status',
            'contact_person',
            'phone',
            'email',
            'address',
            'manager_employee_id',
            'manager_name',
            'assigned_employee_ids',
            'is_default',
            'storage_capacity',
            'notes',
            'location_count',
            'tracked_product_count',
            'created_at',
            'updated_at',
        )

    def get_address(self, obj: Warehouse) -> dict:
        data = {
            'address_line1': obj.address_line1,
            'city': obj.city,
            'state': obj.state,
            'postal_code': obj.postal_code,
            'country': obj.country,
        }
        if obj.address_line2:
            data['address_line2'] = obj.address_line2
        if obj.district:
            data['district'] = obj.district
        return data

    def get_manager_name(self, obj: Warehouse) -> str:
        if obj.manager_employee:
            return obj.manager_employee.user.full_name or obj.contact_person
        return obj.contact_person

    def get_assigned_employee_ids(self, obj: Warehouse) -> list[str]:
        return [str(m_id) for m_id in obj.assigned_employees.values_list('id', flat=True)]

    def get_location_count(self, obj: Warehouse) -> int:
        if hasattr(obj, '_location_count'):
            return int(obj._location_count)
        return obj.locations.count()

    def get_tracked_product_count(self, obj: Warehouse) -> int:
        if hasattr(obj, '_tracked_product_count'):
            return int(obj._tracked_product_count)
        return obj.inventory_stocks.values('product_id').distinct().count()


class WarehouseWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    code = serializers.CharField(max_length=40)
    type = serializers.ChoiceField(
        choices=Warehouse.WarehouseType.choices,
        default=Warehouse.WarehouseType.MAIN,
    )
    description = serializers.CharField(required=False, allow_blank=True, default='')
    status = serializers.ChoiceField(
        choices=Warehouse.Status.choices,
        default=Warehouse.Status.ACTIVE,
    )
    contact_person = serializers.CharField(max_length=150)
    phone = serializers.CharField(max_length=40)
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    address_line1 = serializers.CharField(max_length=255)
    address_line2 = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    city = serializers.CharField(max_length=100)
    district = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    state = serializers.CharField(max_length=100)
    postal_code = serializers.CharField(max_length=32)
    country = serializers.CharField(max_length=100, default='India')
    manager_employee_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    assigned_employee_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        default=list,
    )
    is_default = serializers.BooleanField(default=False)
    storage_capacity = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    notes = serializers.CharField(required=False, allow_blank=True, default='')
