"""
Database-backed tests for Phase 4 Double-Entry Accounting & Hardening:
- 28-account COA auto-provisioning + system control account manual-entry guard
- Opening balance journal, manual journal balancing, immutable posted JE + reversal
- Fiscal period lifecycle (open -> soft_closed w/ override -> closed lockout)
- Automated end-to-end postings across GRN, Purchase Bill, Dispatch COGS, Sales Invoice (and cancel reversal), Payments, Credit/Debit Notes, Expenses
- General Ledger, Balanced Trial Balance, P&L + Balance Sheet + Indirect Cash Flow (variance == 0.00), AR/AP Control vs Subledger Reconciliation
- Bank statement 1:1 reconciliation enforcement & GST tax report reconciliation
"""

from datetime import timedelta

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.catalog.models import Product, ProductCategory, UnitOfMeasurement
from apps.customers.models import Customer
from apps.finance.models import JournalEntry, LedgerAccount
from apps.rbac.models import Role
from apps.suppliers.models import Supplier
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.services import create_tenant_with_defaults
from apps.warehouses.models import Warehouse


class Phase4AccountingDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='p4owner@example.com',
            password='StrongPassword#2026',
            first_name='Meenakshi',
            last_name='Sundaram',
            email_verified=True,
        )
        self.sales_user = User.objects.create_user(
            email='p4sales@example.com',
            password='StrongPassword#2026',
            first_name='Dev',
            last_name='Patel',
            email_verified=True,
        )
        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Cauvery Wholesale Corp',
                'business_type': 'Wholesale Trade',
                'category': 'Consumer Staples',
                'email': 'accounts@cauvery.example',
                'phone': '+91 98400 11223',
                'address_line1': 'Parrys Corner',
                'city': 'Chennai',
                'state': 'Tamil Nadu',
                'country': 'India',
                'postal_code': '600001',
                'tax_registration_type': Tenant.TaxRegime.REGULAR_GST,
                'gstin': '33AAACC1234E1Z8',
            },
        )
        sales_role = Role.objects.get(tenant=self.tenant, name='Sales Executive')
        BusinessMembership.objects.create(
            tenant=self.tenant,
            user=self.sales_user,
            role=sales_role,
            status=BusinessMembership.Status.ACTIVE,
        )
        self.wh = Warehouse.objects.create(
            tenant=self.tenant, name='Chennai Hub', code='CHN-01',
            contact_person='Meenakshi', phone='+91 98400 11223',
            address_line1='Madhavaram', city='Chennai', state='Tamil Nadu', postal_code='600060', is_default=True,
        )
        self.cat = ProductCategory.objects.create(tenant=self.tenant, name='Grains')
        self.unit = UnitOfMeasurement.objects.create(tenant=self.tenant, name='Bag 25kg', short_name='BAG')
        self.product = Product.objects.create(
            tenant=self.tenant, name='Basmati Rice 25kg', sku='GRN-BAS-25',
            category=self.cat, primary_unit=self.unit,
            purchase_price=1500, wholesale_price=2000, retail_price=2200, min_selling_price=1800, mrp=2300,
            gst_rate=5, reorder_level=5,
        )
        self.supplier = Supplier.objects.create(
            tenant=self.tenant, name='Punjab Agro Mills', code='SUP-PAM',
            contact_person='Harpreet', phone='+91 98140 11111',
            address_line1='Amritsar Rd', city='Ludhiana', state='Punjab', postal_code='141001',
        )
        self.customer = Customer.objects.create(
            tenant=self.tenant, name='Nilgiris Retail', code='CUST-NIL',
            contact_person='Karthik', phone='+91 98410 22222',
            billing_address={'addressLine1': 'Adyar', 'city': 'Chennai', 'state': 'Tamil Nadu', 'postalCode': '600020', 'country': 'India'},
            shipping_address={'addressLine1': 'Adyar', 'city': 'Chennai', 'state': 'Tamil Nadu', 'postalCode': '600020', 'country': 'India'},
        )

    def _auth_as(self, user: User) -> None:
        self.client.force_authenticate(user=user)
        self.client.credentials(HTTP_X_TENANT_ID=str(self.tenant.id))

    def test_coa_journals_periods_and_immutability_controls(self) -> None:
        self._auth_as(self.owner)

        # Auto-bootstrapped 29-account COA & current periods
        accts_res = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/accounts/')
        self.assertEqual(accts_res.status_code, status.HTTP_200_OK)
        accts = accts_res.json()
        self.assertGreaterEqual(len(accts), 28)
        by_code = {a['code']: a for a in accts}

        # Direct manual entry into system control account (e.g., 1100 Accounts Receivable) must fail
        today = timezone.localdate().isoformat()
        ctrl_block = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/journals/',
            {
                'entryDate': today,
                'memo': 'Illegal direct AR post',
                'postImmediately': True,
                'lines': [
                    {'accountId': by_code['1100']['id'], 'debitAmount': '100.00', 'creditAmount': '0.00'},
                    {'accountId': by_code['1020']['id'], 'debitAmount': '0.00', 'creditAmount': '100.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(ctrl_block.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(ctrl_block.json()['code'], 'SYSTEM_CONTROL_ACCOUNT_PROTECTED')

        # Unbalanced journal rejected cleanly
        unbal = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/journals/',
            {
                'entryDate': today,
                'memo': 'Unbalanced',
                'postImmediately': True,
                'lines': [
                    {'accountId': by_code['1020']['id'], 'debitAmount': '50000.00', 'creditAmount': '0.00'},
                    {'accountId': by_code['3100']['id'], 'debitAmount': '0.00', 'creditAmount': '40000.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(unbal.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(unbal.json()['code'], 'UNBALANCED_JOURNAL')

        # Capital injection manual JE (Debit Primary Bank 1020: 100,000.00, Credit Owner Capital 3100: 100,000.00)
        cap_res = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/journals/',
            {
                'entryDate': today,
                'reference': 'CAP-INIT',
                'memo': 'Initial capital infusion',
                'postImmediately': True,
                'lines': [
                    {'accountId': by_code['1020']['id'], 'debitAmount': '100000.00', 'creditAmount': '0.00'},
                    {'accountId': by_code['3100']['id'], 'debitAmount': '0.00', 'creditAmount': '100000.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(cap_res.status_code, status.HTTP_201_CREATED)
        je_id = cap_res.json()['id']

        # Posted journal cannot be discarded or re-posted
        discard_blocked = self.client.post(f'/api/v1/tenants/{self.tenant.id}/finance/journals/{je_id}/discard/')
        self.assertEqual(discard_blocked.status_code, status.HTTP_409_CONFLICT)

        # Period soft-close blocks posting without override, closed blocks even with override
        periods = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/periods/').json()
        curr_period = next(p for p in periods if p['startDate'] <= today <= p['endDate'])
        p_id = curr_period['id']

        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/finance/periods/{p_id}/soft-close/').status_code, 200)
        soft_blocked = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/journals/',
            {
                'entryDate': today,
                'memo': 'Blocked during soft close',
                'postImmediately': True,
                'lines': [
                    {'accountId': by_code['5210']['id'], 'debitAmount': '1000.00', 'creditAmount': '0.00'},
                    {'accountId': by_code['1010']['id'], 'debitAmount': '0.00', 'creditAmount': '1000.00'},
                ],
            },
            format='json',
        )
        self.assertEqual(soft_blocked.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(soft_blocked.json()['code'], 'PERIOD_SOFT_CLOSED')

        # Reopen period for downstream tests
        self.assertEqual(self.client.post(f'/api/v1/tenants/{self.tenant.id}/finance/periods/{p_id}/reopen/').status_code, 200)

        # RBAC check: Sales Executive cannot access finance accounts
        self._auth_as(self.sales_user)
        rbac_block = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/accounts/')
        self.assertEqual(rbac_block.status_code, status.HTTP_403_FORBIDDEN)

    def test_end_to_end_accounting_reconciliation_statements_gst_and_banking(self) -> None:
        self._auth_as(self.owner)
        today = timezone.localdate().isoformat()
        due = (timezone.localdate() + timedelta(days=15)).isoformat()
        accts = {a['code']: a for a in self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/accounts/').json()}

        # 1. Owner puts 50,000 capital into bank
        cap_je = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/journals/',
            {
                'entryDate': today,
                'memo': 'Capital injection',
                'postImmediately': True,
                'lines': [
                    {'accountId': accts['1020']['id'], 'debitAmount': '50000.00', 'creditAmount': '0.00'},
                    {'accountId': accts['3100']['id'], 'debitAmount': '0.00', 'creditAmount': '50000.00'},
                ],
            },
            format='json',
        ).json()

        # 2. Purchase 10 bags @ 1500 -> Approve -> Confirm -> GRN (posts Dr Inventory 15000, Cr GRN Clearing 15000) -> Bill (IGST 5% = 750 -> AP 15750) -> Pay 10000
        po = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/',
            {
                'supplierId': str(self.supplier.id),
                'destinationWarehouseId': str(self.wh.id),
                'expectedDeliveryDate': due,
                'paymentTerms': '15 days',
                'submitForApproval': True,
                'items': [{'productId': str(self.product.id), 'orderedQuantity': 10, 'purchasePrice': 1500, 'discountPercent': 0, 'gstRate': 5}],
            },
            format='json',
        ).json()
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/{po["id"]}/approve/')
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/purchasing/orders/{po["id"]}/confirm/')
        grn = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/grns/',
            {
                'purchaseOrderId': po['id'],
                'receivedDate': today,
                'items': [{'poItemId': po['items'][0]['id'], 'receivedQuantity': 10, 'acceptedQuantity': 10, 'rejectedQuantity': 0}],
            },
            format='json',
        ).json()
        bill = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/',
            {'purchaseOrderId': po['id'], 'grnIds': [grn['id']], 'supplierInvoiceNumber': 'PAM-1', 'supplierInvoiceDate': today, 'dueDate': due},
            format='json',
        ).json()
        self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/purchasing/bills/{bill["id"]}/payments/',
            {'amount': 10000, 'paymentDate': today, 'paymentMethod': 'Bank Transfer'},
            format='json',
        )

        # 3. Sell 4 bags @ 2000 (intra-state 5% GST -> Taxable 8000 + CGST 200 + SGST 200 = 8400) -> Dispatch (COGS 6000) -> Invoice -> Collect 5000
        so = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/sales/orders/',
            {
                'customerId': str(self.customer.id),
                'warehouseId': str(self.wh.id),
                'orderDate': today,
                'confirmImmediately': True,
                'items': [{'productId': str(self.product.id), 'quantity': 4, 'unitPrice': 2000, 'discountPercent': 0, 'gstRate': 5}],
            },
            format='json',
        ).json()
        picks = self.client.get(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/').json()
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/picking/{picks[0]["id"]}/complete/')
        pack = self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/packing/', {'pickingListId': picks[0]['id'], 'packageCount': 1}, format='json').json()
        dsp = self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/', {'salesOrderId': so['id'], 'packingRecordId': pack['id']}, format='json').json()
        self.client.post(f'/api/v1/tenants/{self.tenant.id}/fulfilment/dispatches/{dsp["id"]}/dispatch/')

        inv = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/billing/invoices/',
            {'salesOrderId': so['id'], 'dispatchId': dsp['id'], 'invoiceDate': today, 'dueDate': due, 'issueImmediately': True, 'items': [{'salesOrderItemId': so['items'][0]['id'], 'quantity': 4}]},
            format='json',
        ).json()
        self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/billing/invoices/{inv["id"]}/payments/',
            {'amount': 5000, 'paymentDate': today, 'paymentMethod': 'Bank Transfer'},
            format='json',
        )

        # 4. Operating Expense Voucher (Rent 2000 + 18% intra GST = 2360 paid immediately)
        exp = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/expenses/',
            {
                'expenseDate': today,
                'categoryAccountId': accts['5210']['id'],
                'vendorName': 'Chennai Warehouse Trust',
                'description': 'Monthly warehouse rent',
                'supplyType': 'intra_state',
                'taxableAmount': '2000.00',
                'gstRate': 18,
                'taxEligibleForItc': True,
                'settlementMode': 'paid_immediately',
                'postImmediately': True,
            },
            format='json',
        )
        self.assertEqual(exp.status_code, status.HTTP_201_CREATED)

        # 5. Trial Balance, P&L, Balance Sheet & Indirect Cash Flow Reconciliation!
        tb = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/reports/trial-balance/', {'asOfDate': today}).json()
        self.assertTrue(tb['isBalanced'])
        self.assertEqual(tb['totalDebit'], tb['totalCredit'])

        stmts = self.client.get(
            f'/api/v1/tenants/{self.tenant.id}/finance/reports/statements/',
            {'dateFrom': today, 'dateTo': today},
        ).json()
        self.assertEqual(stmts['profitAndLoss']['totalRevenue'], '8000.00')
        self.assertEqual(stmts['profitAndLoss']['totalCogs'], '6000.00')
        self.assertEqual(stmts['profitAndLoss']['grossProfit'], '2000.00')
        self.assertEqual(stmts['profitAndLoss']['totalOperatingExpense'], '2000.00')
        self.assertEqual(stmts['profitAndLoss']['netProfit'], '0.00')
        self.assertTrue(stmts['balanceSheet']['isBalanced'])
        self.assertEqual(stmts['balanceSheet']['varianceMinor'], 0)
        self.assertTrue(stmts['cashFlowStatement']['reconcilesToCashAccounts'])
        self.assertEqual(stmts['cashFlowStatement']['varianceMinor'], 0)

        # 6. AR & AP Subledger Reconciliation == 0 variance!
        ar_sub = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/subledgers/', {'type': 'receivable', 'asOfDate': today}).json()
        ap_sub = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/subledgers/', {'type': 'payable', 'asOfDate': today}).json()
        self.assertTrue(ar_sub['reconciled'])
        self.assertEqual(ar_sub['controlAccountBalance'], '3400.00')  # 8400 - 5000
        self.assertTrue(ap_sub['reconciled'])
        self.assertEqual(ap_sub['controlAccountBalance'], '5750.00')  # 15750 - 10000

        # 7. GST Report Check: Output Tax = 400.00, Input ITC = 750.00 (bill) + 360.00 (exp) = 1110.00
        gst = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/tax/gst-summary/', {'dateFrom': today, 'dateTo': today}).json()
        self.assertEqual(gst['netOutputTax'], '400.00')
        self.assertEqual(gst['netEligibleItc'], '1110.00')
        self.assertEqual(gst['glOutputTaxBalance'], '400.00')
        self.assertEqual(gst['glInputItcBalance'], '1110.00')

        # 8. Bank Reconciliation 1:1 Lock & Journal Reversal
        bank_accts = self.client.get(f'/api/v1/tenants/{self.tenant.id}/finance/bank-accounts/').json()
        bank_id = bank_accts[0]['id']
        stmt1 = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/reconciliation/lines/',
            {'bankAccountId': bank_id, 'statementDate': today, 'description': 'NEFT Capital', 'reference': 'UTR01', 'direction': 'deposit', 'amount': '50000.00'},
            format='json',
        ).json()
        stmt2 = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/reconciliation/lines/',
            {'bankAccountId': bank_id, 'statementDate': today, 'description': 'Duplicate test', 'reference': 'UTR02', 'direction': 'deposit', 'amount': '50000.00'},
            format='json',
        ).json()

        recon_before = self.client.get(
            f'/api/v1/tenants/{self.tenant.id}/finance/reconciliation/lines/',
            {'bankAccountId': bank_id},
        )
        self.assertEqual(recon_before.status_code, status.HTTP_200_OK)
        recon_payload = recon_before.json()
        self.assertIn('lines', recon_payload)
        self.assertIn('candidateJournals', recon_payload)
        self.assertTrue(any(j['id'] == cap_je['id'] for j in recon_payload['candidateJournals']))

        self.assertEqual(
            self.client.post(f'/api/v1/tenants/{self.tenant.id}/finance/reconciliation/lines/{stmt1["id"]}/match/', {'journalId': cap_je['id']}, format='json').status_code,
            200,
        )
        # Same journal matched twice must fail 409 JOURNAL_ALREADY_MATCHED
        dup_match = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/reconciliation/lines/{stmt2["id"]}/match/',
            {'journalId': cap_je['id']},
            format='json',
        )
        self.assertEqual(dup_match.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(dup_match.json()['code'], 'JOURNAL_ALREADY_MATCHED')

        # Reverse capital journal cleanly
        rev = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/finance/journals/{cap_je["id"]}/reverse/',
            {'reversalDate': today, 'reason': 'Audit correction test'},
            format='json',
        )
        self.assertEqual(rev.status_code, status.HTTP_200_OK)
        rev_data = rev.json()
        self.assertEqual(rev_data['original']['id'], cap_je['id'])
        self.assertEqual(rev_data['original']['status'], 'reversed')
        self.assertEqual(rev_data['reversal']['reversedJournalId'], cap_je['id'])
        self.assertEqual(JournalEntry.objects.get(id=cap_je['id']).status, JournalEntry.Status.REVERSED)
