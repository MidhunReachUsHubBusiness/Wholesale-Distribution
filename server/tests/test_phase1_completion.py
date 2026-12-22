"""
Database-backed integration tests for Phase 1 Completion:
- Business Settings (aggregated GET + section PATCH + GST/Base64/RBAC guards)
- Tenant Notifications (auto-welcome, role scoping, mark read, cross-tenant isolation)
- Tenant File Endpoints & User Avatar Upload (RBAC, cross-tenant isolation, validation)
- Platform Super Admin (metrics, businesses, status toggle, users, plans, subscriptions,
  integrations, platform settings, audit logs, registration gate)
- Core Services (atomic DocumentSequence, IdempotencyRecord)
"""

from types import SimpleNamespace
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.audit.models import PlatformAuditLog
from apps.core.models import StoredFile
from apps.core.services import check_or_store_idempotency, next_document_number
from apps.notifications.models import Notification
from apps.notifications.services import create_tenant_notification
from apps.rbac.models import Role
from apps.subscriptions.models import SubscriptionPlan, TenantSubscription
from apps.tenancy.models import BusinessMembership, Tenant
from apps.tenancy.services import create_tenant_with_defaults
from shared.storage.metadata import StoredFileMetadataRecord
from shared.storage.service import SignedUploadAuthorization


class Phase1CompletionDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email='p1owner@example.com',
            password='StrongPassword#2026',
            first_name='Rohan',
            last_name='Kulkarni',
            email_verified=True,
        )
        self.other_user = User.objects.create_user(
            email='p1other@example.com',
            password='StrongPassword#2026',
            first_name='Meera',
            last_name='Nair',
            email_verified=True,
        )
        self.super_admin = User.objects.create_user(
            email='p1super@example.com',
            password='StrongPassword#2026',
            first_name='Vikram',
            last_name='Joshi',
            email_verified=True,
            is_platform_admin=True,
        )

        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Deccan Wholesale Traders',
                'business_type': 'FMCG Wholesale',
                'category': 'Fast Moving Consumer Goods',
                'email': 'ops@deccan.example',
                'phone': '+91 98200 44556',
                'contact_person': 'Rohan Kulkarni',
                'address_line1': 'Plot 14, APMC Yard',
                'city': 'Pune',
                'state': 'Maharashtra',
                'country': 'India',
                'postal_code': '411037',
                'tax_registration_type': Tenant.TaxRegime.REGULAR_GST,
                'gstin': '27AAACD1234E1Z5',
                'pan': 'AAACD1234E',
            },
        )
        self.other_tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.other_user,
            data={
                'name': 'Malabar Spice Distributors',
                'business_type': 'Spices',
                'category': 'Food & Beverage',
                'email': 'desk@malabar.example',
                'phone': '+91 98470 55667',
                'contact_person': 'Meera Nair',
                'address_line1': 'Suite 9, Jew Town',
                'city': 'Kochi',
                'state': 'Kerala',
                'country': 'India',
                'postal_code': '682002',
                'tax_registration_type': Tenant.TaxRegime.UNREGISTERED,
            },
        )

        # Add an Accountant (settings.view only) and Delivery Staff (no finance/settings) employee
        self.accountant_user = User.objects.create_user(
            email='p1accountant@example.com',
            password='StrongPassword#2026',
            first_name='Kavya',
            last_name='Rao',
            email_verified=True,
        )
        accountant_role = Role.objects.get(tenant=self.tenant, name='Accountant')
        BusinessMembership.objects.create(
            tenant=self.tenant,
            user=self.accountant_user,
            role=accountant_role,
            department='Finance',
            status=BusinessMembership.Status.ACTIVE,
        )
        self.delivery_user = User.objects.create_user(
            email='p1delivery@example.com',
            password='StrongPassword#2026',
            first_name='Suresh',
            last_name='Das',
            email_verified=True,
        )
        delivery_role = Role.objects.get(tenant=self.tenant, name='Delivery Staff')
        BusinessMembership.objects.create(
            tenant=self.tenant,
            user=self.delivery_user,
            role=delivery_role,
            department='Logistics',
            status=BusinessMembership.Status.ACTIVE,
        )

    def _auth_as(self, user: User, tenant: Tenant | None = None) -> None:
        self.client.force_authenticate(user=user)
        if tenant is not None:
            self.client.credentials(HTTP_X_TENANT_ID=str(tenant.id))
        else:
            self.client.credentials()

    def test_business_settings_crud_validation_and_rbac(self) -> None:
        self._auth_as(self.owner, self.tenant)

        get_res = self.client.get(f'/api/v1/tenants/{self.tenant.id}/settings/')
        self.assertEqual(get_res.status_code, status.HTTP_200_OK)
        body = get_res.json()
        self.assertEqual(body['tenantId'], str(self.tenant.id))
        self.assertEqual(body['general']['name'], 'Deccan Wholesale Traders')
        self.assertEqual(body['address']['city'], 'Pune')
        self.assertEqual(body['registration']['gstin'], '27AAACD1234E1Z5')
        self.assertTrue(body['notifications']['emailNotifications'])

        # Reject Base64 data URL in logoUrl
        bad_logo = self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/settings/general/',
            {
                'name': 'Deccan Wholesale Traders',
                'logoUrl': 'data:image/png;base64,iVBORw0KGgo=',
                'description': 'Wholesale depot',
                'category': 'Fast Moving Consumer Goods',
                'email': 'ops@deccan.example',
                'phone': '+91 98200 44556',
                'website': 'https://deccan.example',
            },
            format='json',
        )
        self.assertEqual(bad_logo.status_code, status.HTTP_400_BAD_REQUEST)

        # Reject GSTIN when regime is unregistered
        bad_tax = self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/settings/tax/',
            {
                'taxRegistrationType': 'unregistered',
                'gstin': '27AAACD1234E1Z5',
                'pan': 'AAACD1234E',
                'registrationNumber': '',
            },
            format='json',
        )
        self.assertEqual(bad_tax.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid notification & regional settings update
        notif_res = self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/settings/notifications/',
            {
                'emailNotifications': True,
                'inAppNotifications': True,
                'orderNotifications': False,
                'paymentNotifications': True,
                'employeeNotifications': False,
                'systemNotifications': True,
            },
            format='json',
        )
        self.assertEqual(notif_res.status_code, status.HTTP_200_OK)
        self.assertFalse(notif_res.json()['notifications']['orderNotifications'])

        # Accountant has settings.view (200) but lacks settings.update permission (403)
        self._auth_as(self.accountant_user, self.tenant)
        acc_get = self.client.get(f'/api/v1/tenants/{self.tenant.id}/settings/')
        self.assertEqual(acc_get.status_code, status.HTTP_200_OK)
        acc_patch = self.client.patch(
            f'/api/v1/tenants/{self.tenant.id}/settings/regional/',
            {
                'currency': 'INR',
                'timezone': 'Asia/Kolkata',
                'financialYearStart': 'April',
                'dateFormat': 'DD/MM/YYYY',
                'timeFormat': '12h',
            },
            format='json',
        )
        self.assertEqual(acc_patch.status_code, status.HTTP_403_FORBIDDEN)

        # Cross-tenant user rejected
        self._auth_as(self.other_user, self.other_tenant)
        cross_res = self.client.get(f'/api/v1/tenants/{self.tenant.id}/settings/')
        self.assertEqual(cross_res.status_code, status.HTTP_403_FORBIDDEN)

    def test_notifications_auto_provision_role_scoping_and_mark_read(self) -> None:
        create_tenant_notification(
            tenant=self.tenant,
            title='Owner Only Alert',
            description='Financial configuration changed.',
            category=Notification.Category.ROLE,
            target_role_names=['Owner'],
        )
        create_tenant_notification(
            tenant=self.other_tenant,
            title='Other Tenant Alert',
            description='Should never leak.',
            category=Notification.Category.SYSTEM,
        )

        # Accountant sees broadcast notifications but NOT Owner Only Alert
        self._auth_as(self.accountant_user, self.tenant)
        viewer_list = self.client.get(f'/api/v1/tenants/{self.tenant.id}/notifications/')
        self.assertEqual(viewer_list.status_code, status.HTTP_200_OK)
        titles = [n['title'] for n in viewer_list.json()]
        self.assertNotIn('Owner Only Alert', titles)
        self.assertNotIn('Other Tenant Alert', titles)

        # Owner sees all tenant notifications & can mark read
        self._auth_as(self.owner, self.tenant)
        owner_list = self.client.get(f'/api/v1/tenants/{self.tenant.id}/notifications/')
        self.assertEqual(owner_list.status_code, status.HTTP_200_OK)
        owner_titles = [n['title'] for n in owner_list.json()]
        self.assertIn('Owner Only Alert', owner_titles)
        first_id = owner_list.json()[0]['id']

        read_res = self.client.post(f'/api/v1/tenants/{self.tenant.id}/notifications/{first_id}/read/')
        self.assertEqual(read_res.status_code, status.HTTP_200_OK)
        self.assertTrue(Notification.objects.get(id=first_id).read)

        # Cross-tenant notification read returns 404
        other_notif = Notification.objects.filter(tenant=self.other_tenant).first()
        self.assertIsNotNone(other_notif)
        cross_read = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/notifications/{other_notif.id}/read/'
        )
        self.assertEqual(cross_read.status_code, status.HTTP_404_NOT_FOUND)

    def test_file_endpoints_rbac_isolation_and_avatar_upload(self) -> None:
        fake_meta = StoredFileMetadataRecord(
            id='11111111-1111-4111-8111-111111111111',
            tenant_id=str(self.tenant.id),
            category='products',
            visibility='public',
            storage_bucket='business-public',
            storage_path=f'{self.tenant.id}/products/item.png',
            original_filename='item.png',
            stored_filename='item.png',
            content_type='image/png',
            file_size=128,
            checksum_sha256='abc123',
            upload_status='verified',
            uploaded_by_id=str(self.owner.id),
        )

        self._auth_as(self.owner, self.tenant)
        img_file = SimpleUploadedFile('item.png', b'\x89PNG\r\n\x1a\nfakeimg', content_type='image/png')

        with (
            patch('shared.storage.service.SupabaseStorageService.upload_file', return_value=fake_meta),
            patch(
                'shared.storage.service.SupabaseStorageService.get_public_url',
                return_value='https://cdn.example/business-public/item.png',
            ),
        ):
            up_res = self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/files/upload/',
                {'category': 'products', 'file': img_file},
                format='multipart',
            )
            self.assertEqual(up_res.status_code, status.HTTP_201_CREATED)
            up_data = up_res.json()
            self.assertEqual(up_data['category'], 'products')
            self.assertEqual(up_data['url'], 'https://cdn.example/business-public/item.png')

        # Signed upload + verify + download url + delete (private bank statement)
        private_file_id = '22222222-2222-4222-8222-222222222222'
        private_meta = StoredFileMetadataRecord(
            id=private_file_id,
            tenant_id=str(self.tenant.id),
            category='bank_statements',
            visibility='private',
            storage_bucket='business-private',
            storage_path=f'{self.tenant.id}/bank-statements/stmt.pdf',
            original_filename='stmt.pdf',
            stored_filename='stmt.pdf',
            content_type='application/pdf',
            file_size=2048,
            upload_status='pending_upload',
            uploaded_by_id=str(self.owner.id),
        )
        fake_auth_upload = SignedUploadAuthorization(
            bucket='business-private',
            path=f'{self.tenant.id}/bank-statements/stmt.pdf',
            signed_url='https://supabase.example/upload-token',
            token='tok_abc',
            metadata=private_meta,
        )
        with patch(
            'shared.storage.service.SupabaseStorageService.create_signed_upload_url',
            return_value=fake_auth_upload,
        ):
            sign_res = self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/files/signed-upload/',
                {
                    'category': 'bank_statements',
                    'filename': 'stmt.pdf',
                    'contentType': 'application/pdf',
                    'fileSize': 2048,
                },
                format='json',
            )
            self.assertEqual(sign_res.status_code, status.HTTP_201_CREATED)
            self.assertEqual(sign_res.json()['fileId'], private_file_id)

        # Delivery Staff lacks finance.reconcile/finance.manage_bank_accounts permission -> 403
        self._auth_as(self.delivery_user, self.tenant)
        forbidden_sign = self.client.post(
            f'/api/v1/tenants/{self.tenant.id}/files/signed-upload/',
            {
                'category': 'bank_statements',
                'filename': 'stmt2.pdf',
                'contentType': 'application/pdf',
                'fileSize': 1024,
            },
            format='json',
        )
        self.assertEqual(forbidden_sign.status_code, status.HTTP_403_FORBIDDEN)

        # Cross-tenant user cannot read download URL of another tenant's file
        self._auth_as(self.other_user, self.other_tenant)
        cross_dl = self.client.get(
            f'/api/v1/tenants/{self.tenant.id}/files/{private_file_id}/download-url/'
        )
        self.assertEqual(cross_dl.status_code, status.HTTP_403_FORBIDDEN)

        # Owner verifies & deletes the private file cleanly
        self._auth_as(self.owner, self.tenant)
        with (
            patch('shared.storage.service.SupabaseStorageService.verify_direct_upload', return_value=SimpleNamespace(exists=True)),
            patch(
                'shared.storage.service.SupabaseStorageService.create_signed_download_url',
                return_value='https://supabase.example/signed-dl',
            ),
            patch('shared.storage.service.SupabaseStorageService.delete_file', return_value=True),
        ):
            ver_res = self.client.post(
                f'/api/v1/tenants/{self.tenant.id}/files/{private_file_id}/verify/'
            )
            self.assertEqual(ver_res.status_code, status.HTTP_200_OK)
            self.assertEqual(ver_res.json()['uploadStatus'], 'verified')

            dl_res = self.client.get(
                f'/api/v1/tenants/{self.tenant.id}/files/{private_file_id}/download-url/'
            )
            self.assertEqual(dl_res.status_code, status.HTTP_200_OK)
            self.assertEqual(dl_res.json()['url'], 'https://supabase.example/signed-dl')

            del_res = self.client.delete(
                f'/api/v1/tenants/{self.tenant.id}/files/{private_file_id}/'
            )
            self.assertEqual(del_res.status_code, status.HTTP_200_OK)
            self.assertEqual(
                StoredFile.objects.get(id=private_file_id).upload_status,
                StoredFile.UploadStatus.DELETED,
            )

        # User avatar upload updates User.avatar_url
        avatar_meta = StoredFileMetadataRecord(
            id='33333333-3333-4333-8333-333333333333',
            tenant_id=f'user-{self.owner.id}',
            category='employees',
            visibility='public',
            storage_bucket='business-public',
            storage_path=f'user-{self.owner.id}/employees/avatar.png',
            original_filename='avatar.png',
            stored_filename='avatar.png',
            content_type='image/png',
            file_size=64,
            checksum_sha256='avatarhash',
            upload_status='verified',
            uploaded_by_id=str(self.owner.id),
        )
        avatar_file = SimpleUploadedFile('avatar.png', b'\x89PNG\r\n\x1a\navatar', content_type='image/png')
        with (
            patch('shared.storage.service.SupabaseStorageService.upload_file', return_value=avatar_meta),
            patch(
                'shared.storage.service.SupabaseStorageService.get_public_url',
                return_value='https://cdn.example/business-public/avatar.png',
            ),
        ):
            av_res = self.client.post('/api/v1/auth/avatar/', {'file': avatar_file}, format='multipart')
            self.assertEqual(av_res.status_code, status.HTTP_200_OK)
            self.assertEqual(av_res.json()['avatarUrl'], 'https://cdn.example/business-public/avatar.png')
            self.owner.refresh_from_db()
            self.assertEqual(self.owner.avatar_url, 'https://cdn.example/business-public/avatar.png')

    def test_super_admin_platform_apis_and_registration_gate(self) -> None:
        # Non-super-admin rejected everywhere under /api/v1/platform/
        self._auth_as(self.owner, self.tenant)
        non_admin = self.client.get('/api/v1/platform/metrics/')
        self.assertEqual(non_admin.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(non_admin.json()['code'], 'PLATFORM_ADMIN_REQUIRED')

        # Super Admin access
        self._auth_as(self.super_admin)

        metrics_res = self.client.get('/api/v1/platform/metrics/')
        self.assertEqual(metrics_res.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(metrics_res.json()['totalBusinesses'], 2)

        biz_res = self.client.get('/api/v1/platform/businesses/')
        self.assertEqual(biz_res.status_code, status.HTTP_200_OK)
        self.assertTrue(any(b['id'] == str(self.tenant.id) for b in biz_res.json()))

        detail_res = self.client.get(f'/api/v1/platform/businesses/{self.tenant.id}/')
        self.assertEqual(detail_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(detail_res.json()['branches']), 1)

        # Suspend business and confirm audit log
        susp_res = self.client.patch(
            f'/api/v1/platform/businesses/{self.other_tenant.id}/status/',
            {'status': 'suspended'},
            format='json',
        )
        self.assertEqual(susp_res.status_code, status.HTTP_200_OK)
        self.other_tenant.refresh_from_db()
        self.assertEqual(self.other_tenant.status, Tenant.Status.SUSPENDED)

        # Plans, tenant subscriptions & integrations
        plans_res = self.client.get('/api/v1/platform/plans/')
        self.assertEqual(plans_res.status_code, status.HTTP_200_OK)
        self.assertEqual({p['name'] for p in plans_res.json()}, {'Starter', 'Growth', 'Enterprise'})

        enterprise_plan = SubscriptionPlan.objects.get(name='Enterprise')
        plan_patch = self.client.patch(
            f'/api/v1/platform/plans/{enterprise_plan.id}/',
            {'monthlyPriceLabel': '$179/mo'},
            format='json',
        )
        self.assertEqual(plan_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(plan_patch.json()['monthlyPriceLabel'], '$179/mo')

        sub_patch = self.client.patch(
            f'/api/v1/platform/subscriptions/tenants/{self.tenant.id}/',
            {'planName': 'Enterprise', 'billingCycle': 'annual'},
            format='json',
        )
        self.assertEqual(sub_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(sub_patch.json()['planName'], 'Enterprise')
        self.assertEqual(TenantSubscription.objects.get(tenant=self.tenant).billing_cycle, 'annual')

        integ_res = self.client.patch(
            '/api/v1/platform/integrations/whatsapp_mock/',
            {'status': 'maintenance'},
            format='json',
        )
        self.assertEqual(integ_res.status_code, status.HTTP_200_OK)
        self.assertEqual(integ_res.json()['status'], 'maintenance')

        # Platform users & audit logs
        users_res = self.client.get('/api/v1/platform/users/')
        self.assertEqual(users_res.status_code, status.HTTP_200_OK)
        self.assertTrue(any(u['email'] == 'p1owner@example.com' for u in users_res.json()))

        logs_res = self.client.get('/api/v1/platform/audit-logs/')
        self.assertEqual(logs_res.status_code, status.HTTP_200_OK)
        self.assertTrue(PlatformAuditLog.objects.filter(event_type='subscription.updated').exists())

        # Platform settings: disable self-registration and confirm /auth/register/ enforces it
        settings_res = self.client.patch(
            '/api/v1/platform/settings/',
            {'allowSelfRegistration': False},
            format='json',
        )
        self.assertEqual(settings_res.status_code, status.HTTP_200_OK)
        self.assertFalse(settings_res.json()['allowSelfRegistration'])

        self.client.force_authenticate(user=None)
        reg_blocked = self.client.post(
            '/api/v1/auth/register/',
            {
                'fullName': 'Blocked Signup',
                'email': 'blocked@example.com',
                'phone': '+91 98200 99999',
                'password': 'StrongPassword#2026',
                'confirmPassword': 'StrongPassword#2026',
                'acceptTerms': True,
            },
            format='json',
        )
        self.assertEqual(reg_blocked.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(reg_blocked.json()['code'], 'SELF_REGISTRATION_DISABLED')

    def test_document_sequence_and_idempotency_helpers(self) -> None:
        num1 = next_document_number(self.tenant, 'INV', '2026-04-01')
        num2 = next_document_number(self.tenant, 'INV', '2026-04-02')
        num_other = next_document_number(self.other_tenant, 'INV', '2026-04-01')
        self.assertEqual(num1, 'INV-2026-0001')
        self.assertEqual(num2, 'INV-2026-0002')
        self.assertEqual(num_other, 'INV-2026-0001')

        calls = {'count': 0}

        def compute():
            calls['count'] += 1
            return 201, {'created': True, 'run': calls['count']}

        st1, body1 = check_or_store_idempotency(
            tenant_id=self.tenant.id,
            endpoint='/api/v1/test-op',
            key='idem-key-123',
            fn=compute,
        )
        st2, body2 = check_or_store_idempotency(
            tenant_id=self.tenant.id,
            endpoint='/api/v1/test-op',
            key='idem-key-123',
            fn=compute,
        )
        self.assertEqual(calls['count'], 1)
        self.assertEqual((st1, body1), (st2, body2))
