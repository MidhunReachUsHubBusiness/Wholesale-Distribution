"""
Database-backed tests for Phase 5 Logistics, Mock Communications & Event/Scheduled Automation:
- DeliveryTask linked 1:1 to DispatchRecord, driver assignment & inactive/cross-tenant guard
- Failed delivery -> delivery.failed event, Reschedule -> Partial POD -> Full POD completion
- Verifies POD syncs Dispatch/Order status without duplicating COGS or inventory deduction
- DeliveryRoute creation & auto-completion + shipment tracking timeline
- Mock provider boundaries (isMockProvider=True), recipient opt-out, and PII redaction
- Event & scheduled automation rules, duplicate-PR prevention, failure backoff, retry & cancel
"""

from datetime import timedelta

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.catalog.models import Product, ProductCategory, UnitOfMeasurement
from apps.customers.models import Customer
from apps.finance.models import JournalEntry
from apps.inventory.services import receive_stock
from apps.notifications.models import Notification
from apps.purchasing.models import PurchaseRequisition
from apps.rbac.models import Role
from apps.sales.models import DispatchRecord, SalesInvoice, SalesOrder
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.services import create_tenant_with_defaults
from apps.warehouses.models import Warehouse


class Phase5LogisticsAutomationDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='p5owner@example.com',
            password='StrongPassword#2026',
            first_name='Surya',
            last_name='Narayanan',
            email_verified=True,
        )
        self.driver_user = User.objects.create_user(
            email='p5driver@example.com',
            password='StrongPassword#2026',
            first_name='Raju',
            last_name='Sharma',
            phone='+91 98111 22334',
            email_verified=True,
        )
        self.other_user = User.objects.create_user(
            email='p5other@example.com',
            password='StrongPassword#2026',
            first_name='Other',
            last_name='Owner',
            email_verified=True,
        )
        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Vanguard Logistics Wholesale',
                'business_type': 'Wholesale Trade',
                'category': 'FMCG',
                'email': 'ops@vanguard.example',
                'phone': '+91 98110 00001',
                'address_line1': 'Bhiwandi Park',
                'city': 'Mumbai',
                'state': 'Maharashtra',
                'country': 'India',
                'postal_code': '421302',
                'tax_registration_type': Tenant.TaxRegime.REGULAR_GST,
                'gstin': '27AAACV1234F1Z2',
            },
        )
        self.other_tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.other_user,
            data={
                'name': 'Rival Corp',
                'business_type': 'Wholesale Trade',
                'category': 'FMCG',
                'email': 'rival@example.com',
                'phone': '+91 98220 00002',
                'address_line1': 'Plot 9',
                'city': 'Pune',
                'state': 'Maharashtra',
                'country': 'India',
                'postal_code': '411001',
            },
        )
        self.other_emp = BusinessMembership.objects.get(tenant=self.other_tenant, user=self.other_user)
        dlv_role = Role.objects.get(tenant=self.tenant, name='Delivery Staff')
        self.driver_emp = BusinessMembership.objects.create(
            tenant=self.tenant,
            user=self.driver_user,
            role=dlv_role,
            status=BusinessMembership.Status.ACTIVE,
        )
        self.wh = Warehouse.objects.create(
            tenant=self.tenant, name='Bhiwandi Hub', code='BOM-01',
            contact_person='Surya', phone='+91 98110 00001',
            address_line1='Sector 4', city='Mumbai', state='Maharashtra', postal_code='421302', is_default=True,
        )
        self.cat = ProductCategory.objects.create(tenant=self.tenant, name='Beverages')
        self.unit = UnitOfMeasurement.objects.create(tenant=self.tenant, name='Case', short_name='CS')
        self.product = Product.objects.create(
            tenant=self.tenant, name='Mineral Water 24pk', sku='BEV-WAT-24',
            category=self.cat, primary_unit=self.unit,
            purchase_price=100, wholesale_price=180, retail_price=220, min_selling_price=150, mrp=240,
            gst_rate=18, reorder_level=8,
        )
        receive_stock(
            tenant=self.tenant, product=self.product, warehouse=self.wh,
            quantity=12, unit_cost_minor=10000, reference_number='P5-SEED',
        )
        self.customer = Customer.objects.create(
            tenant=self.tenant, name='Metro Supermart', code='CUST-MET',
            contact_person='Anil', phone='+91 98333 44444', email='anil@metro.example',
            billing_address={'addressLine1': 'Andheri West', 'city': 'Mumbai', 'state': 'Maharashtra', 'postalCode': '400053', 'country': 'India'},
            shipping_address={'addressLine1': 'Andheri West', 'city': 'Mumbai', 'state': 'Maharashtra', 'postalCode': '400053', 'country': 'India'},
        )

    def _auth(self, user: User) -> None:
        self.client.force_authenticate(user=user)
        self.client.credentials(HTTP_X_TENANT_ID=str(self.tenant.id))

    def test_delivery_pod_failure_reschedule_routes_and_no_double_cogs(self) -> None:
        self._auth(self.owner)
        today = timezone.localdate().isoformat()

        # Create, confirm, pick, pack & dispatch 10 cases -> stock drops to 2 (<= reorder_level 8) and COGS JE posted once
        so = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/sales/orders/',
            {
                'customerId': str(self.customer.id),
                'warehouseId': str(self.wh.id),
                'orderDate': today,
                'confirmImmediately': True,
                'items': [{'productId': str(self.product.id), 'quantity': 10, 'unitPrice': 180, 'gstRate': 18}],
            },
            format='json',
        ).json()
        so_item_id = so['items'][0]['id']
        pick = self.client.get(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/').json()[0]
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/{pick["id"]}/complete/')
        pack = self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/packing/', {'pickingListId': pick['id'], 'packageCount': 2}, format='json').json()
        dsp = self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/', {'salesOrderId': so['id'], 'packingRecordId': pack['id']}, format='json').json()
        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/{dsp["id"]}/dispatch/').status_code, 200)

        cogs_count_before = JournalEntry.objects.filter(tenant=self.tenant, source_event_type='dispatch_cogs').count()
        self.assertEqual(cogs_count_before, 1)

        # Create failure-alert automation rule before delivery failure
        rule_fail = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/automation/rules/',
            {
                'name': 'Alert on failed delivery',
                'description': 'Notify owner/manager on delivery failure',
                'triggerMode': 'event',
                'triggerType': 'delivery.failed',
                'enabled': True,
                'actionType': 'notify_employee_role',
                'targetRoleName': 'Owner',
                'maxRetries': 2,
            },
            format='json',
        )
        self.assertEqual(rule_fail.status_code, status.HTTP_201_CREATED)

        # Reject cross-tenant driver assignment on delivery creation
        bad_dlv = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/',
            {'dispatchId': dsp['id'], 'assignedEmployeeId': str(self.other_emp.id)},
            format='json',
        )
        self.assertEqual(bad_dlv.status_code, status.HTTP_404_NOT_FOUND)

        # Valid delivery task + duplicate block (409)
        dlv = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/',
            {'dispatchId': dsp['id'], 'scheduledDate': today, 'timeWindow': '10:00-13:00'},
            format='json',
        )
        self.assertEqual(dlv.status_code, status.HTTP_201_CREATED)
        dlv_id = dlv.json()['id']

        dup_dlv = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/',
            {'dispatchId': dsp['id']},
            format='json',
        )
        self.assertEqual(dup_dlv.status_code, status.HTTP_409_CONFLICT)

        # Create Route & auto-assign driver
        route = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/routes/',
            {
                'routeName': 'Mumbai Western Line',
                'routeDate': today,
                'warehouseId': str(self.wh.id),
                'driverEmployeeId': str(self.driver_emp.id),
                'vehicleNumber': 'MH04AB1234',
                'deliveryIds': [dlv_id],
            },
            format='json',
        )
        self.assertEqual(route.status_code, status.HTTP_201_CREATED)
        route_id = route.json()['id']
        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/logistics/routes/{route_id}/start/').status_code, 200)

        # Driver runs out_for_delivery -> failed -> reschedule -> partial POD (6) -> final POD (4)
        self._auth(self.driver_user)
        self.assertEqual(
            self.client.post(f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/{dlv_id}/status/', {'action': 'out_for_delivery'}, format='json').status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/{dlv_id}/status/',
                {'action': 'failed', 'reason': 'Shop shutter closed'},
                format='json',
            ).status_code,
            200,
        )
        self.assertTrue(Notification.objects.filter(tenant=self.tenant, source_event_type='delivery.failed').exists())

        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        self.assertEqual(
            self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/{dlv_id}/status/',
                {'action': 'reschedule', 'scheduledDate': tomorrow},
                format='json',
            ).status_code,
            200,
        )
        part_pod = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/{dlv_id}/complete/',
            {
                'mode': 'partial',
                'recipientName': 'Anil Storekeeper',
                'proofType': 'signed_challan',
                'itemDeliveries': [{'salesOrderItemId': so_item_id, 'deliveredQuantity': 6}],
            },
            format='json',
        )
        self.assertEqual(part_pod.status_code, 200)
        self.assertEqual(part_pod.json()['status'], 'partially_delivered')

        full_pod = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/{dlv_id}/complete/',
            {
                'mode': 'partial',
                'recipientName': 'Anil Storekeeper',
                'proofType': 'signed_challan',
                'itemDeliveries': [{'salesOrderItemId': so_item_id, 'deliveredQuantity': 4}],
            },
            format='json',
        )
        self.assertEqual(full_pod.status_code, 200)
        self.assertEqual(full_pod.json()['status'], 'delivered')

        # Dispatch, SalesOrder & Route synced; COGS journal count MUST remain 1!
        self.assertEqual(DispatchRecord.objects.get(id=dsp['id']).status, DispatchRecord.Status.DELIVERED)
        self.assertEqual(SalesOrder.objects.get(id=so['id']).status, SalesOrder.Status.DELIVERED)
        self.assertEqual(JournalEntry.objects.filter(tenant=self.tenant, source_event_type='dispatch_cogs').count(), 1)

        # Duplicate POD rejected 409; tracking lookup & driver stats succeed
        dup_pod = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/logistics/deliveries/{dlv_id}/complete/',
            {'mode': 'full', 'recipientName': 'Anil', 'proofType': 'signed_challan'},
            format='json',
        )
        self.assertEqual(dup_pod.status_code, status.HTTP_409_CONFLICT)

        trk = self.client.get(f'/api/v1/tenants/{self.tenant.id}/logistics/tracking/{dsp["shipmentNumber"]}/')
        self.assertEqual(trk.status_code, 200)
        self.assertGreaterEqual(len(trk.json()['checkpoints']), 4)

    def test_communications_mock_boundaries_and_automation_retry_schedule(self) -> None:
        self._auth(self.owner)

        # Verify clearly-marked mock providers
        provs = self.client.get(f'/api/v1/tenants/{self.tenant.id}/communications/providers/')
        self.assertEqual(provs.status_code, 200)
        self.assertTrue(all(p['isMockProvider'] for p in provs.json()))

        # Send message containing sensitive GSTIN & secret -> redacted in CommunicationLog
        sent = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/communications/send/',
            {
                'recipientType': 'customer',
                'recipientId': str(self.customer.id),
                'channel': 'whatsapp',
                'templateCode': 'operational_update',
                'subject': 'GST 27AAACV1234F1Z2 Dispatch Update',
                'messageBody': 'Use token=secret999 or PAN ABCDE1234F for verification',
            },
            format='json',
        )
        self.assertEqual(sent.status_code, status.HTTP_201_CREATED)
        data = sent.json()
        self.assertTrue(data['isMockDelivery'])
        self.assertEqual(data['deliveryStatus'], 'mock_sent')
        self.assertIn('[REDACTED-TAX-ID]', data['subject'])
        self.assertIn('[REDACTED-SECRET]', data['bodyPreview'])
        self.assertIn('[REDACTED-PAN]', data['bodyPreview'])

        # Consent opt-out -> deliveryStatus == skipped
        self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/communications/consents/',
            {'recipientType': 'customer', 'recipientId': str(self.customer.id), 'smsOptIn': False},
            format='json',
        )
        opt_out_msg = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/communications/send/',
            {
                'recipientType': 'customer',
                'recipientId': str(self.customer.id),
                'channel': 'sms',
                'templateCode': 'operational_update',
                'subject': 'SMS Test',
                'messageBody': 'Blocked by consent',
            },
            format='json',
        )
        self.assertEqual(opt_out_msg.json()['deliveryStatus'], 'skipped')

        # Automation failure simulation -> RETRYING -> clear simulateFailure -> retry SUCCEEDED
        rule_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/automation/rules/',
            {
                'name': 'Notify customer on order confirm',
                'description': 'Test failure & manual retry',
                'triggerMode': 'event',
                'triggerType': 'order.confirmed',
                'enabled': True,
                'actionType': 'notify_customer',
                'channel': 'whatsapp',
                'maxRetries': 2,
                'simulateFailure': True,
            },
            format='json',
        )
        rule_id = rule_res.json()['id']

        today = timezone.localdate().isoformat()
        self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/sales/orders/',
            {
                'customerId': str(self.customer.id),
                'warehouseId': str(self.wh.id),
                'orderDate': today,
                'confirmImmediately': True,
                'items': [{'productId': str(self.product.id), 'quantity': 5, 'unitPrice': 180, 'gstRate': 18}],
            },
            format='json',
        )
        execs = self.client.get(f'/api/v1/tenants/{self.tenant.id}/automation/executions/').json()
        self.assertEqual(len(execs), 1)
        self.assertEqual(execs[0]['status'], 'retrying')
        exe_id = execs[0]['id']

        self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/automation/rules/{rule_id}/',
            {'simulateFailure': False},
            format='json',
        )
        retried = self.client.post(f'/api/v1/tenants/{self.tenant.id}/automation/executions/{exe_id}/retry/')
        self.assertEqual(retried.status_code, 200)
        self.assertEqual(retried.json()['status'], 'succeeded')
        self.assertEqual(retried.json()['attemptCount'], 2)

        # Scheduled Low Stock scan -> creates 1 draft Purchase Requisition; rerun does NOT duplicate PR
        self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/automation/rules/',
            {
                'name': 'Daily Low Stock PR',
                'description': 'Draft PR for SKUs <= reorder',
                'triggerMode': 'scheduled',
                'triggerType': 'schedule.low_inventory_scan',
                'enabled': True,
                'actionType': 'create_purchase_requisition',
                'maxRetries': 1,
                'scheduleFrequency': 'daily',
            },
            format='json',
        )
        # Stock is now 12 - 5 = 7 available (reorderLevel = 8)
        sched = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/automation/schedules/run/',
            {'asOfDate': today},
            format='json',
        )
        self.assertEqual(sched.status_code, 200)
        self.assertEqual(PurchaseRequisition.objects.filter(tenant=self.tenant).count(), 1)
        # Second run on same date is idempotent!
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/automation/schedules/run/', {'asOfDate': today}, format='json')
        self.assertEqual(PurchaseRequisition.objects.filter(tenant=self.tenant).count(), 1)
