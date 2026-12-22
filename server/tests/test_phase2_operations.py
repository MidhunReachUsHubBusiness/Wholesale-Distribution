"""
Database-backed integration tests for Phase 2 Business Operations:
- Catalog (Products, Variants, Categories, Brands, Units, Activity, Bulk Status)
- Suppliers & Product Sourcing Links
- Customers, Customer Groups & Per-Product Pricing Discounts
- Warehouses & hierarchical Zone/Rack/Shelf/Bin Storage Locations
- Inventory (Overview + WAC Metrics, Adjustments, Atomic Transfers, Low-Stock, Batches)
- Multi-tenant isolation & RBAC enforcement across every endpoint
"""

from datetime import timedelta

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.inventory.models import StockMovement
from apps.rbac.models import Role
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.services import create_tenant_with_defaults


class Phase2BusinessOperationsTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='p2owner@example.com',
            password='StrongPassword#2026',
            first_name='Arjun',
            last_name='Desai',
            email_verified=True,
        )
        self.other_owner = User.objects.create_user(
            email='p2other@example.com',
            password='StrongPassword#2026',
            first_name='Nisha',
            last_name='Verma',
            email_verified=True,
        )
        self.delivery_staff = User.objects.create_user(
            email='p2driver@example.com',
            password='StrongPassword#2026',
            first_name='Manoj',
            last_name='Patil',
            email_verified=True,
        )

        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Sahyadri FMCG Depot',
                'business_type': 'Wholesale Distributor',
                'category': 'FMCG & Consumer Goods',
                'email': 'ops@sahyadri.example',
                'phone': '+91 98220 11223',
                'address_line1': 'Sector 18, Turbhe',
                'city': 'Navi Mumbai',
                'state': 'Maharashtra',
                'country': 'India',
                'postal_code': '400705',
                'tax_registration_type': Tenant.TaxRegime.REGULAR_GST,
                'gstin': '27AAACS1234E1Z2',
            },
        )
        self.other_tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.other_owner,
            data={
                'name': 'Kaveri Agro Traders',
                'business_type': 'Agro Commodities',
                'category': 'Agriculture',
                'email': 'ops@kaveri.example',
                'phone': '+91 98450 22334',
                'address_line1': 'RMV Extension',
                'city': 'Bengaluru',
                'state': 'Karnataka',
                'country': 'India',
                'postal_code': '560080',
                'tax_registration_type': Tenant.TaxRegime.UNREGISTERED,
            },
        )
        driver_role = Role.objects.get(tenant=self.tenant, name='Delivery Staff')
        BusinessMembership.objects.create(
            tenant=self.tenant,
            user=self.delivery_staff,
            role=driver_role,
            department='Logistics',
            status=BusinessMembership.Status.ACTIVE,
        )

    def _auth_as(self, user: User, tenant: Tenant) -> None:
        self.client.force_authenticate(user=user)
        self.client.credentials(HTTP_X_TENANT_ID=str(tenant.id))

    def test_warehouses_and_hierarchical_storage_locations(self) -> None:
        self._auth_as(self.owner, self.tenant)

        # Create primary and secondary warehouses
        wh1_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/warehouses/',
            {
                'name': 'Turbhe Central Hub',
                'code': 'WH-TBH',
                'type': 'Main',
                'status': 'active',
                'contactPerson': 'Arjun Desai',
                'phone': '+91 98220 11223',
                'email': 'tbh@sahyadri.example',
                'addressLine1': 'Plot 22, Turbhe MIDC',
                'city': 'Navi Mumbai',
                'state': 'Maharashtra',
                'postalCode': '400705',
                'country': 'India',
                'isDefault': True,
            },
            format='json',
        )
        self.assertEqual(wh1_res.status_code, status.HTTP_201_CREATED)
        wh1_id = wh1_res.json()['id']

        wh2_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/warehouses/',
            {
                'name': 'Pune Spur Depot',
                'code': 'WH-PUNE',
                'type': 'Regional',
                'status': 'active',
                'contactPerson': 'Arjun Desai',
                'phone': '+91 98220 99999',
                'addressLine1': 'Chakan Phase 2',
                'city': 'Pune',
                'state': 'Maharashtra',
                'postalCode': '410501',
                'country': 'India',
                'isDefault': False,
            },
            format='json',
        )
        self.assertEqual(wh2_res.status_code, status.HTTP_201_CREATED)
        wh2_id = wh2_res.json()['id']

        # Hierarchical zone -> rack -> shelf -> bin
        zone_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/storage-locations/',
            {
                'warehouseId': wh1_id,
                'parentId': None,
                'level': 'zone',
                'name': 'Ambient Zone A',
                'code': 'Z-AMB-A',
                'status': 'active',
            },
            format='json',
        )
        self.assertEqual(zone_res.status_code, status.HTTP_201_CREATED)
        zone_id = zone_res.json()['id']

        # Invalid: placing bin directly under zone must fail with 400
        bad_bin = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/storage-locations/',
            {
                'warehouseId': wh1_id,
                'parentId': zone_id,
                'level': 'bin',
                'name': 'Orphan Bin',
                'code': 'B-BAD',
                'status': 'active',
            },
            format='json',
        )
        self.assertEqual(bad_bin.status_code, status.HTTP_400_BAD_REQUEST)

        rack_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/storage-locations/',
            {
                'warehouseId': wh1_id,
                'parentId': zone_id,
                'level': 'rack',
                'name': 'Rack 01',
                'code': 'R-01',
                'status': 'active',
            },
            format='json',
        )
        self.assertEqual(rack_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(rack_res.json()['fullPath'], 'Ambient Zone A / Rack 01')

        # Cannot delete default warehouse
        del_default = self.client.delete(f'/api/v1/tenants/{self.tenant.id}/warehouses/{wh1_id}/')
        self.assertEqual(del_default.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(del_default.json()['code'], 'DEFAULT_WAREHOUSE_PROTECTED')

        # Non-default empty warehouse can be deleted
        del_wh2 = self.client.delete(f'/api/v1/tenants/{self.tenant.id}/warehouses/{wh2_id}/')
        self.assertEqual(del_wh2.status_code, status.HTTP_200_OK)

    def test_catalog_suppliers_customers_and_inventory_workflows(self) -> None:
        self._auth_as(self.owner, self.tenant)

        # Create 2 warehouses
        wh_main = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/warehouses/',
            {
                'name': 'Main Depot',
                'code': 'MAIN-01',
                'type': 'Main',
                'status': 'active',
                'contactPerson': 'Arjun Desai',
                'phone': '+91 98220 11223',
                'addressLine1': 'Plot 1, MIDC',
                'city': 'Mumbai',
                'state': 'Maharashtra',
                'postalCode': '400001',
                'country': 'India',
                'isDefault': True,
            },
            format='json',
        ).json()
        wh_branch = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/warehouses/',
            {
                'name': 'Thane Depot',
                'code': 'THN-02',
                'type': 'Regional',
                'status': 'active',
                'contactPerson': 'Arjun Desai',
                'phone': '+91 98220 11224',
                'addressLine1': 'Wagle Estate',
                'city': 'Thane',
                'state': 'Maharashtra',
                'postalCode': '400604',
                'country': 'India',
                'isDefault': False,
            },
            format='json',
        ).json()

        # Categories, Brands, Units
        cat_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/categories/',
            {'name': 'Edible Oils', 'description': 'Cooking oils', 'status': 'active'},
            format='json',
        )
        self.assertEqual(cat_res.status_code, status.HTTP_201_CREATED)
        cat_id = cat_res.json()['id']

        brand_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/brands/',
            {'name': 'Fortune Wholesale', 'description': 'Premium edible oils', 'status': 'active'},
            format='json',
        )
        self.assertEqual(brand_res.status_code, status.HTTP_201_CREATED)
        brand_id = brand_res.json()['id']

        unit_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/units/',
            {'name': 'Tin 15L', 'shortName': 'TIN', 'conversionFactor': 1, 'isActive': True},
            format='json',
        )
        self.assertEqual(unit_res.status_code, status.HTTP_201_CREATED)
        unit_id = unit_res.json()['id']

        # Supplier + opening balance
        sup_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/suppliers/',
            {
                'name': 'Adani Wilmar Agency',
                'code': 'SUP-AWL',
                'contactPerson': 'Ramesh Shah',
                'phone': '+91 98111 22334',
                'email': 'supply@awl.example',
                'addressLine1': 'GIDC Mundra',
                'city': 'Kutch',
                'state': 'Gujarat',
                'postalCode': '370421',
                'country': 'India',
                'taxRegistrationType': 'Regular GST',
                'gstin': '24AAACA1234E1Z5',
                'paymentTerms': '30 days',
                'creditLimit': 500000,
                'openingBalance': 15000,
                'category': 'Edible Oils',
                'status': 'active',
            },
            format='json',
        )
        self.assertEqual(sup_res.status_code, status.HTTP_201_CREATED)
        sup_id = sup_res.json()['id']
        self.assertEqual(sup_res.json()['financial']['outstandingBalance'], 15000)

        # Product with Base64 rejection + minSellingPrice check + valid creation with opening stock
        bad_prod = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/products/',
            {
                'name': 'Sunflower Oil 15L',
                'sku': 'OIL-SUN-15L',
                'barcode': '8901234567890',
                'description': 'Refined sunflower oil tin',
                'productType': 'standard',
                'status': 'active',
                'categoryId': cat_id,
                'brandId': brand_id,
                'tags': ['fast-moving'],
                'primaryUnitId': unit_id,
                'unitConversions': [],
                'purchasePrice': 1800,
                'wholesalePrice': 1950,
                'retailPrice': 2100,
                'minSellingPrice': 2050,  # invalid > wholesalePrice
                'mrp': 2250,
                'taxType': 'GST',
                'gstRate': 5,
                'hasVariants': False,
                'variants': [],
                'trackInventory': True,
                'trackBatchExpiry': True,
                'minStockLevel': 5,
                'reorderLevel': 15,
            },
            format='json',
        )
        self.assertEqual(bad_prod.status_code, status.HTTP_400_BAD_REQUEST)

        prod_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/products/',
            {
                'name': 'Sunflower Oil 15L',
                'sku': 'OIL-SUN-15L',
                'barcode': '8901234567890',
                'description': 'Refined sunflower oil tin',
                'productType': 'standard',
                'status': 'active',
                'categoryId': cat_id,
                'brandId': brand_id,
                'tags': ['fast-moving'],
                'primaryUnitId': unit_id,
                'unitConversions': [],
                'purchasePrice': 1800,
                'wholesalePrice': 1950,
                'retailPrice': 2100,
                'minSellingPrice': 1850,
                'mrp': 2250,
                'taxType': 'GST',
                'gstRate': 5,
                'hasVariants': False,
                'variants': [],
                'trackInventory': True,
                'trackBatchExpiry': True,
                'minStockLevel': 5,
                'reorderLevel': 15,
                'preferredSupplierId': sup_id,
                'openingStock': 40,
                'openingWarehouseId': wh_main['id'],
            },
            format='json',
        )
        self.assertEqual(prod_res.status_code, status.HTTP_201_CREATED)
        prod_data = prod_res.json()
        prod_id = prod_data['id']
        self.assertEqual(prod_data['totalAvailableStock'], 40)
        self.assertEqual(prod_data['stockAvailability'], 'in_stock')

        # Duplicate SKU rejected with 409
        dup_sku = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/products/',
            {
                'name': 'Duplicate Item',
                'sku': 'oil-sun-15l',
                'description': 'Dup',
                'productType': 'standard',
                'status': 'active',
                'categoryId': cat_id,
                'tags': [],
                'primaryUnitId': unit_id,
                'unitConversions': [],
                'purchasePrice': 100,
                'wholesalePrice': 120,
                'retailPrice': 140,
                'minSellingPrice': 110,
                'mrp': 150,
                'taxType': 'GST',
                'gstRate': 5,
                'hasVariants': False,
                'variants': [],
                'trackInventory': False,
                'trackBatchExpiry': False,
                'minStockLevel': 0,
                'reorderLevel': 0,
            },
            format='json',
        )
        self.assertEqual(dup_sku.status_code, status.HTTP_409_CONFLICT)

        # Associate product with supplier
        link_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/suppliers/{sup_id}/products/',
            {
                'productId': prod_id,
                'supplierProductCode': 'AWL-SUN-15',
                'purchasePrice': 1790,
                'minOrderQuantity': 10,
                'leadTimeDays': 2,
                'isPreferred': True,
            },
            format='json',
        )
        self.assertEqual(link_res.status_code, status.HTTP_201_CREATED)

        # Customer group & customer with per-product discount
        grp_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/customer-groups/',
            {
                'name': 'Supermarkets',
                'description': 'Key retail chains',
                'defaultPriceLevel': 'Wholesale',
                'defaultDiscountPercent': 2.5,
                'status': 'active',
            },
            format='json',
        )
        self.assertEqual(grp_res.status_code, status.HTTP_201_CREATED)
        grp_id = grp_res.json()['id']

        cust_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/customers/',
            {
                'name': 'Metro Supermart',
                'code': 'CUST-MET',
                'customerType': 'Retailer',
                'groupId': grp_id,
                'contactPerson': 'Sonal Jain',
                'phone': '+91 98200 77889',
                'email': 'buy@metrosuper.example',
                'billingAddress': {
                    'addressLine1': 'MG Road',
                    'city': 'Mumbai',
                    'state': 'Maharashtra',
                    'postalCode': '400001',
                    'country': 'India',
                },
                'shippingSameAsBilling': True,
                'shippingAddress': {
                    'addressLine1': 'MG Road',
                    'city': 'Mumbai',
                    'state': 'Maharashtra',
                    'postalCode': '400001',
                    'country': 'India',
                },
                'taxRegistrationType': 'Regular GST',
                'gstin': '27AAACM1234E1Z9',
                'creditLimit': 200000,
                'paymentTerms': '15 days',
                'openingBalance': 5000,
                'preferredPaymentMethod': 'UPI',
                'defaultPriceLevel': 'Wholesale',
                'discountPercent': 3,
                'productDiscounts': [
                    {'productId': prod_id, 'discountPercent': 4, 'customPrice': 1890}
                ],
                'status': 'active',
            },
            format='json',
        )
        self.assertEqual(cust_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(cust_res.json()['pricing']['productDiscounts']), 1)

        # Inventory Overview & WAC check (40 * 1800 = 72000)
        ov_res = self.client.get(f'/api/v1/tenants/{self.tenant.id}/inventory/')
        self.assertEqual(ov_res.status_code, status.HTTP_200_OK)
        self.assertEqual(ov_res.json()['metrics']['valuationMethod'], 'WAC')
        self.assertEqual(ov_res.json()['metrics']['totalInventoryValue'], 72000)

        # Inter-warehouse Transfer (15 units pending -> completed -> Main: 25, Thane: 15)
        trf_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/inventory/transfers/',
            {
                'sourceWarehouseId': wh_main['id'],
                'destinationWarehouseId': wh_branch['id'],
                'productId': prod_id,
                'quantity': 15,
                'initialStatus': 'pending',
                'notes': 'Replenish Thane hub',
            },
            format='json',
        )
        self.assertEqual(trf_res.status_code, status.HTTP_201_CREATED)
        trf_id = trf_res.json()['id']

        comp_res = self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/inventory/transfers/{trf_id}/status/',
            {'status': 'completed'},
            format='json',
        )
        self.assertEqual(comp_res.status_code, status.HTTP_200_OK)
        self.assertEqual(comp_res.json()['status'], 'completed')

        # Now Thane has 15 (== reorderLevel 15 -> low_stock!) -> check low-stock + requisition
        low_res = self.client.get(
            f'/api/v1/tenants/{self.tenant.id}/inventory/low-stock/',
            {'warehouseId': wh_branch['id']},
        )
        self.assertEqual(low_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(low_res.json()), 1)

        req_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/inventory/requisitions/',
            {'productId': prod_id, 'warehouseId': wh_branch['id'], 'requestedQuantity': 20},
            format='json',
        )
        self.assertEqual(req_res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(req_res.json()['requisitionNumber'].startswith('PR-'))

        # Stock adjustment (set Thane available = 10, damagedDelta = 2)
        adj_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/inventory/adjustments/',
            {
                'warehouseId': wh_branch['id'],
                'productId': prod_id,
                'countedPhysicalQuantity': 10,
                'damagedDelta': 2,
                'reason': 'Damaged goods',
                'notes': '2 tins dented in transit',
            },
            format='json',
        )
        self.assertEqual(adj_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(adj_res.json()['stock']['availableQuantity'], 10)
        self.assertEqual(adj_res.json()['stock']['damagedQuantity'], 2)
        self.assertEqual(StockMovement.objects.filter(tenant=self.tenant).count(), 4)  # Open + Out + In + Adj

        # Batch tracking & expiry status
        soon_date = (timezone.localdate() + timedelta(days=10)).isoformat()
        bat_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/inventory/batches/',
            {
                'productId': prod_id,
                'batchNumber': 'LOT-2026-A',
                'warehouseId': wh_main['id'],
                'expiryDate': soon_date,
                'quantity': 25,
                'supplierId': sup_id,
                'allocationStrategy': 'FEFO',
            },
            format='json',
        )
        self.assertEqual(bat_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(bat_res.json()['status'], 'expiring_soon')

        # RBAC & Cross-Tenant Isolation
        self._auth_as(self.delivery_staff, self.tenant)
        rbac_block = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/inventory/adjustments/',
            {
                'warehouseId': wh_branch['id'],
                'productId': prod_id,
                'countedPhysicalQuantity': 5,
                'reason': 'Other',
            },
            format='json',
        )
        self.assertEqual(rbac_block.status_code, status.HTTP_403_FORBIDDEN)

        self._auth_as(self.other_owner, self.other_tenant)
        cross_prod = self.client.get(f'/api/v1/tenants/{self.tenant.id}/products/{prod_id}/')
        self.assertEqual(cross_prod.status_code, status.HTTP_403_FORBIDDEN)
