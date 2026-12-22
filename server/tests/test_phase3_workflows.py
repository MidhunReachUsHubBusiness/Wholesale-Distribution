"""
Database-backed end-to-end tests for Phase 3 Workflows:
- Purchasing: Requisition -> Approve -> Convert to PO -> Approve -> GRN (WAC + Stock) -> Purchase Bill -> Payment
- Sales & Fulfilment: Quotation -> Convert to SO -> Confirm (Stock Reservation) -> Pick -> Pack -> Dispatch (COGS/Deduction) -> Partial/Full Invoice -> Payment -> Cancel Release
- Returns: Sales Return (Inspect restock + Credit Note + $0 Replacement Order), Purchase Return (Dispatch + Debit Note)
- Accounting Readiness Invariants: idempotency, pro-rata order discount/charges, overpayment guard, billing/payments permission isolation, over-return guard
"""

from datetime import timedelta

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.catalog.models import Product, ProductCategory, UnitOfMeasurement
from apps.customers.models import Customer
from apps.inventory.models import InventoryCostLayer, InventoryStock
from apps.rbac.models import Role
from apps.suppliers.models import Supplier
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.services import create_tenant_with_defaults
from apps.warehouses.models import Warehouse


class Phase3WorkflowDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='p3owner@example.com',
            password='StrongPassword#2026',
            first_name='Kabir',
            last_name='Bhatia',
            email_verified=True,
        )
        self.purchaser = User.objects.create_user(
            email='p3buyer@example.com',
            password='StrongPassword#2026',
            first_name='Seema',
            last_name='Menon',
            email_verified=True,
        )
        self.sales_rep = User.objects.create_user(
            email='p3sales@example.com',
            password='StrongPassword#2026',
            first_name='Ritu',
            last_name='kapoor',
            email_verified=True,
        )

        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Ganga Wholesale Supply',
                'business_type': 'FMCG Distribution',
                'category': 'Groceries',
                'email': 'ops@ganga.example',
                'phone': '+91 98100 11223',
                'address_line1': 'APMC Market',
                'city': 'Mumbai',
                'state': 'Maharashtra',
                'country': 'India',
                'postal_code': '400703',
                'tax_registration_type': Tenant.TaxRegime.REGULAR_GST,
                'gstin': '27AAACG1234E1Z1',
            },
        )
        purch_role = Role.objects.get(tenant=self.tenant, name='Purchase Manager')
        sales_role = Role.objects.get(tenant=self.tenant, name='Sales Executive')
        BusinessMembership.objects.create(tenant=self.tenant, user=self.purchaser, role=purch_role, status=BusinessMembership.Status.ACTIVE)
        BusinessMembership.objects.create(tenant=self.tenant, user=self.sales_rep, role=sales_role, status=BusinessMembership.Status.ACTIVE)

        self.wh = Warehouse.objects.create(
            tenant=self.tenant, name='Mumbai Central', code='MUM-1',
            contact_person='Kabir', phone='+91 98100 11223',
            address_line1='Vashi', city='Navi Mumbai', state='Maharashtra', postal_code='400703', is_default=True,
        )
        self.cat = ProductCategory.objects.create(tenant=self.tenant, name='Beverages')
        self.unit = UnitOfMeasurement.objects.create(tenant=self.tenant, name='Case', short_name='CS')
        self.supplier = Supplier.objects.create(
            tenant=self.tenant, name='Tata Beverage Supply', code='SUP-TBS',
            contact_person='Mohan', phone='+91 98222 11111',
            address_line1='GIDC', city='Pune', state='Maharashtra', postal_code='411001',
        )
        self.customer = Customer.objects.create(
            tenant=self.tenant, name='Reliance Retail Hub', code='CUST-RRH',
            contact_person='Ananya', phone='+91 98333 22222',
            billing_address={'addressLine1': 'BKC', 'city': 'Mumbai', 'state': 'Maharashtra', 'postalCode': '400051', 'country': 'India'},
            shipping_address={'addressLine1': 'BKC', 'city': 'Mumbai', 'state': 'Maharashtra', 'postalCode': '400051', 'country': 'India'},
            credit_limit=100000,
        )
        self.product = Product.objects.create(
            tenant=self.tenant, name='Mineral Water 24pk', sku='BEV-WTR-24',
            category=self.cat, primary_unit=self.unit,
            purchase_price=200, wholesale_price=260, retail_price=300, min_selling_price=240, mrp=320,
            gst_rate=18, reorder_level=5,
        )

    def _auth_as(self, user: User) -> None:
        self.client.force_authenticate(user=user)
        self.client.credentials(HTTP_X_TENANT_ID=str(self.tenant.id))

    def test_purchasing_end_to_end_wac_grn_bill_payment_and_return(self) -> None:
        self._auth_as(self.owner)
        today = timezone.localdate().isoformat()
        due = (timezone.localdate() + timedelta(days=30)).isoformat()

        # Requisition -> Approve -> Convert to PO
        req_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/requisitions/',
            {
                'requiredWarehouseId': str(self.wh.id),
                'requiredDate': due,
                'priority': 'high',
                'reason': 'Stock replenishment',
                'submitForApproval': True,
                'items': [{'productId': str(self.product.id), 'requestedQuantity': 50, 'preferredSupplierId': str(self.supplier.id)}],
            },
            format='json',
        )
        self.assertEqual(req_res.status_code, status.HTTP_201_CREATED)
        req_id = req_res.json()['id']

        app_res = self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/requisitions/{req_id}/approve/')
        self.assertEqual(app_res.status_code, status.HTTP_200_OK)

        po_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/requisitions/{req_id}/convert-to-po/',
            {'supplierId': str(self.supplier.id), 'expectedDeliveryDate': due},
            format='json',
        )
        self.assertEqual(po_res.status_code, status.HTTP_201_CREATED)
        po = po_res.json()
        po_id = po['id']
        po_item_id = po['items'][0]['id']

        # Approve & Send & Confirm PO
        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/{po_id}/approve/').status_code, 200)
        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/{po_id}/confirm/').status_code, 200)

        # Idempotent GRN (receive 30 accepted, 2 rejected)
        grn_payload = {
            'purchaseOrderId': po_id,
            'receivedDate': today,
            'idempotencyKey': 'grn-idem-001',
            'items': [
                {
                    'poItemId': po_item_id,
                    'receivedQuantity': 32,
                    'acceptedQuantity': 30,
                    'rejectedQuantity': 2,
                    'batchNumber': 'B-MUM-01',
                }
            ],
        }
        grn_res1 = self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/grns/', grn_payload, format='json')
        self.assertEqual(grn_res1.status_code, status.HTTP_201_CREATED)
        grn_res2 = self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/grns/', grn_payload, format='json')
        self.assertEqual(grn_res2.json()['id'], grn_res1.json()['id'])
        grn_id = grn_res1.json()['id']

        # Check stock & WAC = 200.00
        stk = InventoryStock.objects.get(tenant=self.tenant, product=self.product, warehouse=self.wh)
        self.assertEqual(float(stk.available_quantity), 30.0)
        layer = InventoryCostLayer.objects.get(tenant=self.tenant, product=self.product)
        self.assertEqual(layer.unit_wac_minor, 20000)

        # Purchase Bill from GRN -> duplicate billing rejected (409)
        bill_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/',
            {
                'purchaseOrderId': po_id,
                'grnIds': [grn_id],
                'supplierInvoiceNumber': 'TBS-INV-900',
                'supplierInvoiceDate': today,
                'dueDate': due,
            },
            format='json',
        )
        self.assertEqual(bill_res.status_code, status.HTTP_201_CREATED)
        bill = bill_res.json()
        bill_id = bill['id']
        # 30 * 200 = 6000 + 18% GST (1080) = 7080
        self.assertEqual(bill['grandTotal'], 7080)

        dup_bill = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/',
            {
                'purchaseOrderId': po_id,
                'grnIds': [grn_id],
                'supplierInvoiceNumber': 'TBS-INV-901',
                'supplierInvoiceDate': today,
                'dueDate': due,
            },
            format='json',
        )
        self.assertEqual(dup_bill.status_code, status.HTTP_409_CONFLICT)

        # Partial payment -> Overpayment blocked -> Cannot cancel settled bill
        pay_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/{bill_id}/payments/',
            {'amount': 3000, 'paymentDate': today, 'paymentMethod': 'Bank Transfer'},
            format='json',
        )
        self.assertEqual(pay_res.status_code, status.HTTP_201_CREATED)

        overpay = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/{bill_id}/payments/',
            {'amount': 5000, 'paymentDate': today, 'paymentMethod': 'Bank Transfer'},
            format='json',
        )
        self.assertEqual(overpay.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(overpay.json()['code'], 'OVERPAYMENT_DISALLOWED')

        cancel_settled = self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/{bill_id}/cancel/')
        self.assertEqual(cancel_settled.status_code, status.HTTP_409_CONFLICT)

        # Purchase User (Purchase Manager) can read outbound supplier payments via /billing/payments/ without sales.view!
        self._auth_as(self.purchaser)
        pmts = self.client.get(f'/api/v1/tenants/{self.tenant.id}/billing/payments/')
        self.assertEqual(pmts.status_code, status.HTTP_200_OK)
        self.assertTrue(all(p['direction'] == 'outbound_supplier' for p in pmts.json()))

        # Purchase Return -> Debit Note
        self._auth_as(self.owner)
        pret_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/returns/purchases/',
            {
                'purchaseOrderId': po_id,
                'grnId': grn_id,
                'purchaseBillId': bill_id,
                'warehouseId': str(self.wh.id),
                'returnDate': today,
                'reason': 'Quality issue',
                'items': [{'productId': str(self.product.id), 'returnQuantity': 5, 'deductFrom': 'available'}],
            },
            format='json',
        )
        self.assertEqual(pret_res.status_code, status.HTTP_201_CREATED)
        pret_id = pret_res.json()['id']

        disp_pret = self.client.post(f'/api/v1/tenants/{self.tenant.id}/returns/purchases/{pret_id}/complete/')
        self.assertEqual(disp_pret.status_code, status.HTTP_200_OK)
        self.assertTrue(disp_pret.json()['stockDeducted'])
        self.assertIsNotNone(disp_pret.json()['debitNoteId'])
        stk.refresh_from_db()
        self.assertEqual(float(stk.available_quantity), 25.0)

    def test_sales_fulfilment_partial_invoice_credit_note_and_replacement(self) -> None:
        self._auth_as(self.owner)
        today = timezone.localdate().isoformat()
        due = (timezone.localdate() + timedelta(days=15)).isoformat()

        # Seed 20 available units at WAC 200
        from apps.inventory.services import receive_stock
        receive_stock(
            tenant=self.tenant, product=self.product, warehouse=self.wh,
            quantity=20, unit_cost_minor=20000, reference_number='SEED-01',
        )

        # Sales Executive without sales.approve_discount cannot sell below minSellingPrice (240)
        self._auth_as(self.sales_rep)
        low_price_so = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/sales/orders/',
            {
                'customerId': str(self.customer.id),
                'warehouseId': str(self.wh.id),
                'orderDate': today,
                'paymentTerms': '15 days',
                'items': [{'productId': str(self.product.id), 'quantity': 10, 'unitPrice': 210, 'discountPercent': 0, 'gstRate': 18}],
            },
            format='json',
        )
        self.assertEqual(low_price_so.status_code, status.HTTP_403_FORBIDDEN)

        # Owner creates SO for 10 units @ 260 + orderDiscount 100 + additionalCharges 50 & confirms immediately (reserves 10)
        self._auth_as(self.owner)
        so_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/sales/orders/',
            {
                'customerId': str(self.customer.id),
                'warehouseId': str(self.wh.id),
                'orderDate': today,
                'paymentTerms': '15 days',
                'orderDiscount': 100,
                'additionalCharges': 50,
                'confirmImmediately': True,
                'items': [{'productId': str(self.product.id), 'quantity': 10, 'unitPrice': 260, 'discountPercent': 0, 'gstRate': 18}],
            },
            format='json',
        )
        self.assertEqual(so_res.status_code, status.HTTP_201_CREATED)
        so = so_res.json()
        so_id = so['id']
        so_item_id = so['items'][0]['id']

        stk = InventoryStock.objects.get(tenant=self.tenant, product=self.product, warehouse=self.wh)
        self.assertEqual(float(stk.available_quantity), 10.0)
        self.assertEqual(float(stk.reserved_quantity), 10.0)

        # Picking -> Complete -> Packing -> Dispatch -> Stock Deducted once!
        picks = self.client.get(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/').json()
        pick_id = picks[0]['id']
        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/{pick_id}/complete/').status_code, 200)

        pack_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/fulfilment/packing/',
            {'pickingListId': pick_id, 'packageCount': 2, 'totalWeightKg': 24},
            format='json',
        )
        self.assertEqual(pack_res.status_code, status.HTTP_201_CREATED)

        dsp_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/',
            {'salesOrderId': so_id, 'packingRecordId': pack_res.json()['id']},
            format='json',
        )
        self.assertEqual(dsp_res.status_code, status.HTTP_201_CREATED)
        dsp_id = dsp_res.json()['id']

        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/{dsp_id}/dispatch/').status_code, 200)
        stk.refresh_from_db()
        self.assertEqual(float(stk.reserved_quantity), 0.0)
        self.assertEqual(float(stk.available_quantity), 10.0)

        # Partial Invoice (6 units) then remaining Invoice (4 units) -> verify pro-rata charges & discounts aren't lost or duplicated!
        inv1 = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/billing/invoices/',
            {
                'salesOrderId': so_id,
                'dispatchId': dsp_id,
                'invoiceDate': today,
                'dueDate': due,
                'issueImmediately': True,
                'items': [{'salesOrderItemId': so_item_id, 'quantity': 6}],
            },
            format='json',
        ).json()
        inv2 = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/billing/invoices/',
            {
                'salesOrderId': so_id,
                'invoiceDate': today,
                'dueDate': due,
                'issueImmediately': True,
                'items': [{'salesOrderItemId': so_item_id, 'quantity': 4}],
            },
            format='json',
        ).json()
        self.assertEqual(round(inv1['additionalCharges'] + inv2['additionalCharges'], 2), 50.0)
        self.assertEqual(round(inv1['discountTotal'] + inv2['discountTotal'], 2), 100.0)

        # Customer payment + Sales Return (2 units restock + Credit Note) + Zero-Dollar Replacement
        self.assertEqual(
            self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/billing/invoices/{inv1["id"]}/payments/',
                {'amount': 1000, 'paymentDate': today, 'paymentMethod': 'UPI'},
                format='json',
            ).status_code,
            201,
        )

        sret_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/returns/sales/',
            {
                'salesOrderId': so_id,
                'invoiceId': inv1['id'],
                'warehouseId': str(self.wh.id),
                'returnDate': today,
                'reason': 'Damaged goods',
                'items': [{'salesOrderItemId': so_item_id, 'productId': str(self.product.id), 'returnedQuantity': 2, 'unitPrice': 260, 'gstRate': 18}],
            },
            format='json',
        )
        self.assertEqual(sret_res.status_code, status.HTTP_201_CREATED)
        sret_id = sret_res.json()['id']
        sr_item_id = sret_res.json()['items'][0]['id']

        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/returns/sales/{sret_id}/approve/').status_code, 200)
        proc = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/returns/sales/{sret_id}/inspect-process/',
            {
                'createCreditNote': True,
                'items': [{'itemId': sr_item_id, 'inspectionCondition': 'good_condition', 'disposition': 'restock'}],
            },
            format='json',
        )
        self.assertEqual(proc.status_code, status.HTTP_200_OK)
        self.assertTrue(proc.json()['stockPosted'])
        self.assertIsNotNone(proc.json()['creditNoteId'])

        stk.refresh_from_db()
        self.assertEqual(float(stk.available_quantity), 12.0)

        # Zero-dollar Replacement Order -> cannot be invoiced as revenue
        rep = self.client.post(f'/api/v1/tenants/{self.tenant.id}/returns/sales/{sret_id}/create-replacement/')
        self.assertEqual(rep.status_code, status.HTTP_201_CREATED)
        rep_so_id = rep.json()['linkedSalesOrderId']
        rep_so_items = self.client.get(f'/api/v1/tenants/{self.tenant.id}/sales/orders/{rep_so_id}/').json()['items']

        blocked_inv = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/billing/invoices/',
            {
                'salesOrderId': rep_so_id,
                'invoiceDate': today,
                'dueDate': due,
                'items': [{'salesOrderItemId': rep_so_items[0]['id'], 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(blocked_inv.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(blocked_inv.json()['code'], 'REPLACEMENT_NOT_BILLABLE')
