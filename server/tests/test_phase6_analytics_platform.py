"""
Database-backed tests for Phase 6 Intelligence, Analytics, Allowlisted Custom Reports,
Supabase Storage Exports, Scheduled Reports & Zero-PII Platform Usage Monitoring.
"""

from datetime import timedelta

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.catalog.models import Product, ProductCategory, UnitOfMeasurement
from apps.core.models import StoredFile
from apps.customers.models import Customer
from apps.rbac.models import Role
from apps.suppliers.models import Supplier
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.services import create_tenant_with_defaults
from apps.warehouses.models import Warehouse


class Phase6AnalyticsPlatformDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='p6owner@example.com',
            password='StrongPassword#2026',
            first_name='Vikram',
            last_name='Desai',
            email_verified=True,
        )
        self.sales_user = User.objects.create_user(
            email='p6sales@example.com',
            password='StrongPassword#2026',
            first_name='Neha',
            last_name='Kulkarni',
            email_verified=True,
        )
        self.super_admin = User.objects.create_user(
            email='p6root@example.com',
            password='StrongPassword#2026',
            first_name='Platform',
            last_name='Admin',
            email_verified=True,
            is_platform_admin=True,
            is_staff=True,
            is_superuser=True,
        )
        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Apex Trade Distributors',
                'business_type': 'Wholesale Trade',
                'category': 'Hardware',
                'email': 'ceo@apextrade.example',
                'phone': '+91 98200 12345',
                'address_line1': 'Nariman Point',
                'city': 'Mumbai',
                'state': 'Maharashtra',
                'country': 'India',
                'postal_code': '400021',
                'tax_registration_type': Tenant.TaxRegime.REGULAR_GST,
                'gstin': '27AAACA5678J1Z1',
            },
        )
        sales_role = Role.objects.get(tenant=self.tenant, name='Sales Executive')
        BusinessMembership.objects.create(
            tenant=self.tenant, user=self.sales_user, role=sales_role, status=BusinessMembership.Status.ACTIVE,
        )
        self.wh = Warehouse.objects.create(
            tenant=self.tenant, name='Taloja Hub', code='BOM-02',
            contact_person='Vikram', phone='+91 98200 12345',
            address_line1='MIDC Taloja', city='Navi Mumbai', state='Maharashtra', postal_code='410208', is_default=True,
        )
        self.cat = ProductCategory.objects.create(tenant=self.tenant, name='Fasteners')
        self.unit = UnitOfMeasurement.objects.create(tenant=self.tenant, name='Box', short_name='BOX')
        self.product = Product.objects.create(
            tenant=self.tenant, name='Steel Bolts M12', sku='HDW-BLT-12',
            category=self.cat, primary_unit=self.unit,
            purchase_price=500, wholesale_price=800, retail_price=950, min_selling_price=700, mrp=1000,
            gst_rate=18, reorder_level=15,
        )
        self.supplier = Supplier.objects.create(
            tenant=self.tenant, name='Tata Steel Industrial', code='SUP-TSI',
            contact_person='Ramesh', phone='+91 98111 00009',
            address_line1='MIDC Kalamboli', city='Navi Mumbai', state='Maharashtra', postal_code='410218',
        )
        self.customer = Customer.objects.create(
            tenant=self.tenant, name='Bajaj Infra Pvt Ltd', code='CUST-BAJ',
            contact_person='Sandeep', phone='+91 98444 55555',
            billing_address={'addressLine1': 'Baner', 'city': 'Pune', 'state': 'Maharashtra', 'postalCode': '411045', 'country': 'India'},
            shipping_address={'addressLine1': 'Baner', 'city': 'Pune', 'state': 'Maharashtra', 'postalCode': '411045', 'country': 'India'},
        )

    def _auth(self, user: User, with_tenant: bool = True) -> None:
        self.client.force_authenticate(user=user)
        if with_tenant:
            self.client.credentials(HTTP_X_TENANT_ID=str(self.tenant.id))
        else:
            self.client.credentials()

    def test_executive_operations_forecasting_and_report_builder_exports(self) -> None:
        self._auth(self.owner)
        today = timezone.localdate().isoformat()
        due = (timezone.localdate() + timedelta(days=15)).isoformat()

        # Execute full Purchase -> Sale -> Dispatch -> Invoice operational flow so GL & Analytics match
        po = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/',
            {
                'supplierId': str(self.supplier.id),
                'destinationWarehouseId': str(self.wh.id),
                'expectedDeliveryDate': due,
                'submitForApproval': True,
                'items': [{'productId': str(self.product.id), 'orderedQuantity': 20, 'purchasePrice': 500, 'gstRate': 18}],
            },
            format='json',
        ).json()
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/{po["id"]}/approve/')
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/{po["id"]}/confirm/')
        grn = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/grns/',
            {'purchaseOrderId': po['id'], 'receivedDate': today, 'items': [{'poItemId': po['items'][0]['id'], 'receivedQuantity': 20, 'acceptedQuantity': 20, 'rejectedQuantity': 0}]},
            format='json',
        ).json()
        self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/',
            {'purchaseOrderId': po['id'], 'grnIds': [grn['id']], 'supplierInvoiceNumber': 'TSI-88', 'supplierInvoiceDate': today, 'dueDate': due},
            format='json',
        )

        # Sell 10 boxes @ 800 (Revenue = 8000.00, COGS = 5000.00, Gross Profit = 3000.00)
        so = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/sales/orders/',
            {
                'customerId': str(self.customer.id),
                'warehouseId': str(self.wh.id),
                'orderDate': today,
                'confirmImmediately': True,
                'items': [{'productId': str(self.product.id), 'quantity': 10, 'unitPrice': 800, 'gstRate': 18}],
            },
            format='json',
        ).json()
        pick = self.client.get(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/').json()[0]
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/{pick["id"]}/complete/')
        pack = self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/packing/', {'pickingListId': pick['id'], 'packageCount': 1}, format='json').json()
        dsp = self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/', {'salesOrderId': so['id'], 'packingRecordId': pack['id']}, format='json').json()
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/{dsp["id"]}/dispatch/')
        self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/billing/invoices/',
            {'salesOrderId': so['id'], 'dispatchId': dsp['id'], 'invoiceDate': today, 'dueDate': due, 'issueImmediately': True, 'items': [{'salesOrderItemId': so['items'][0]['id'], 'quantity': 10}]},
            format='json',
        )

        # 1. Executive & Operations Analytics reconcile strictly to GL
        exec_res = self.client.get(f'/api/v1/tenants/{self.tenant.id}/analytics/executive/', {'dateFrom': today, 'dateTo': today})
        self.assertEqual(exec_res.status_code, 200)
        ex = exec_res.json()
        self.assertEqual(ex['kpis']['glRecognizedRevenue'], '8000.00')
        self.assertEqual(ex['kpis']['glGrossProfit'], '3000.00')
        self.assertEqual(ex['kpis']['inventoryValuationWac'], '5000.00')

        ops = self.client.get(f'/api/v1/tenants/{self.tenant.id}/analytics/operations/', {'dateFrom': today, 'dateTo': today})
        self.assertEqual(ops.status_code, 200)
        self.assertEqual(ops.json()['profitability']['totalEstimatedGrossMargin'], '3000.00')

        # 2. Demand Forecast exposes deterministic run-rate & low_limited_history confidence
        fc = self.client.get(f'/api/v1/tenants/{self.tenant.id}/analytics/forecasting/', {'asOfDate': today, 'lookbackDays': 22, 'targetCoverDays': 21})
        self.assertEqual(fc.status_code, 200)
        row = fc.json()['rows'][0]
        self.assertEqual(row['observedOutwardUnits'], 10.0)
        self.assertEqual(row['confidenceLevel'], 'low_limited_history')
        self.assertIn('NOT ML/ARIMA', fc.json()['methodology']['limitationNote'])

        # 3. Allowlisted Custom Report rejects injected unknown column & persists real CSV export in Supabase Storage
        bad_col = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/analytics/reports/run/',
            {'dataset': 'sales_orders', 'columns': ['orderNumber', '__password_hash']},
            format='json',
        )
        self.assertEqual(bad_col.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(bad_col.json()['code'], 'INVALID_REPORT_FIELD')

        exp = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/analytics/reports/export/',
            {'dataset': 'sales_orders', 'columns': ['orderNumber', 'customerName', 'grandTotal'], 'format': 'csv'},
            format='json',
        )
        self.assertEqual(exp.status_code, 200)
        exp_data = exp.json()
        self.assertFalse(exp_data['audit']['isMockExport'])
        self.assertIsNotNone(exp_data['audit']['storedFileId'])
        self.assertIn('Bajaj Infra Pvt Ltd', exp_data['contentText'])
        self.assertTrue(StoredFile.objects.filter(id=exp_data['audit']['storedFileId']).exists())

        # 4. Scheduled Report create & run-now
        sch = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/analytics/scheduled-reports/',
            {'name': 'Weekly Orders CSV', 'dataset': 'sales_orders', 'format': 'csv', 'frequency': 'weekly', 'recipients': ['cfo@apextrade.example']},
            format='json',
        )
        self.assertEqual(sch.status_code, status.HTTP_201_CREATED)
        sch_id = sch.json()['id']
        run_now = self.client.post(f'/api/v1/tenants/{self.tenant.id}/analytics/scheduled-reports/{sch_id}/run-now/')
        self.assertEqual(run_now.status_code, 200)
        self.assertIsNotNone(run_now.json()['audit']['storedFileId'])

        # 5. Insights endpoint returns low stock insight (10 available <= 15 reorder_level)
        ins = self.client.get(f'/api/v1/tenants/{self.tenant.id}/analytics/insights/', {'dateFrom': today, 'dateTo': today})
        self.assertEqual(ins.status_code, 200)
        self.assertTrue(any(i['category'] == 'inventory' for i in ins.json()))

        # 6. Sales Executive (has view_executive/view_insights only) is blocked from forecasting & report builder
        self._auth(self.sales_user)
        self.assertEqual(
            self.client.get(f'/api/v1/tenants/{self.tenant.id}/analytics/executive/').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(
            self.client.get(f'/api/v1/tenants/{self.tenant.id}/analytics/forecasting/').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/analytics/reports/run/',
                {'dataset': 'general_ledger'},
                format='json',
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_platform_usage_monitoring_zero_pii_and_super_admin_guard(self) -> None:
        # Tenant owner forbidden from /platform/usage/
        self._auth(self.owner, with_tenant=False)
        self.assertEqual(self.client.get('/api/v1/platform/usage/').status_code, status.HTTP_403_FORBIDDEN)

        # Platform Super Admin sees aggregate operational metrics with zero customer/GL PII
        self._auth(self.super_admin, with_tenant=False)
        usage = self.client.get('/api/v1/platform/usage/')
        self.assertEqual(usage.status_code, 200)
        rows = usage.json()
        target = next(r for r in rows if r['tenantId'] == str(self.tenant.id))
        self.assertIn('skuCount', target)
        self.assertIn('domainEventCount', target)
        self.assertNotIn('totalRevenue', target)
        self.assertNotIn('customerNames', target)

        metrics = self.client.get('/api/v1/platform/metrics/')
        self.assertEqual(metrics.status_code, 200)
        self.assertIn('totalDomainEvents', metrics.json())
        self.assertIn('totalAutomationExecutions', metrics.json())
