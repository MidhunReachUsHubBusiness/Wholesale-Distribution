"""
Database-backed integration tests for Authentication, Multi-Tenancy, RBAC, and Security.

Requires a live PostgreSQL database configured in `server/.env` (no SQLite fallback).
Uses Django APITestCase (transaction rollback per test) against `DATABASES['default']`.
"""

from datetime import timedelta
import json
import re

from django.core import mail
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import EmailVerificationCode, PasswordResetToken, User, hash_secret_token
from apps.rbac.catalog import ALL_PERMISSION_CODES, OWNER_PROTECTED_PERMISSIONS
from apps.rbac.models import Role
from apps.tenancy.models import Branch, BusinessInvitation, BusinessMembership, Tenant


class AuthFlowDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.client = APIClient()

    def _register_and_verify(self, email: str = 'owner@acme.test', full_name: str = 'Aarav Mehta') -> User:
        reg_res = self.client.post(
            '/api/v1/auth/register/',
            {
                'fullName': full_name,
                'email': email,
                'phone': '+91 98200 11223',
                'password': 'StrongPassword#2026',
                'confirmPassword': 'StrongPassword#2026',
                'acceptTerms': True,
            },
            format='json',
        )
        self.assertEqual(reg_res.status_code, status.HTTP_201_CREATED)
        user = User.objects.get(email=email)
        self.assertFalse(user.email_verified)

        # Unverified user cannot log in
        login_blocked = self.client.post(
            '/api/v1/auth/login/',
            {'email': email, 'password': 'StrongPassword#2026', 'rememberMe': True},
            format='json',
        )
        self.assertEqual(login_blocked.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(login_blocked.json()['code'], 'EMAIL_NOT_VERIFIED')

        # Set a deterministic OTP code for the verification test
        raw_otp = '654321'
        EmailVerificationCode.objects.filter(user=user, used_at__isnull=True).update(
            code_hash=hash_secret_token(raw_otp)
        )

        verify_res = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': email, 'code': raw_otp},
            format='json',
        )
        self.assertEqual(verify_res.status_code, status.HTTP_200_OK)
        self.assertIn('accessToken', verify_res.json())
        self.assertNotIn('refreshToken', verify_res.json())
        self.assertIn('vantix_refresh', verify_res.cookies)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)
        return user

    def test_login_logout_refresh_rotation_and_blacklist(self) -> None:
        self._register_and_verify()

        login_res = self.client.post(
            '/api/v1/auth/login/',
            {'email': 'owner@acme.test', 'password': 'StrongPassword#2026', 'rememberMe': True},
            format='json',
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        first_refresh = login_res.cookies['vantix_refresh'].value
        csrf_val = login_res.cookies['csrftoken'].value

        # Cookie-based token refresh requires CSRF and rotates refresh cookie
        refresh_res = self.client.post(
            '/api/v1/auth/token/refresh/',
            {},
            format='json',
            HTTP_X_CSRFTOKEN=csrf_val,
        )
        self.assertEqual(refresh_res.status_code, status.HTTP_200_OK)
        self.assertIn('accessToken', refresh_res.json())
        second_refresh = refresh_res.cookies['vantix_refresh'].value
        self.assertNotEqual(first_refresh, second_refresh)

        # Replay of blacklisted first refresh token fails with 401
        self.client.cookies['vantix_refresh'] = first_refresh
        replay_res = self.client.post(
            '/api/v1/auth/token/refresh/',
            {},
            format='json',
            HTTP_X_CSRFTOKEN=csrf_val,
        )
        self.assertEqual(replay_res.status_code, status.HTTP_401_UNAUTHORIZED)

        # Valid logout blacklists active refresh cookie and clears auth cookies
        self.client.cookies['vantix_refresh'] = second_refresh
        logout_res = self.client.post(
            '/api/v1/auth/logout/',
            {},
            format='json',
            HTTP_X_CSRFTOKEN=csrf_val,
        )
        self.assertEqual(logout_res.status_code, status.HTTP_200_OK)
        self.assertEqual(logout_res.cookies['vantix_refresh'].value, '')

    def test_jwt_cookie_csrf_enforcement_and_unauthorized_rejection(self) -> None:
        self._register_and_verify()

        csrf_client = APIClient(enforce_csrf_checks=True)
        login_res = csrf_client.post(
            '/api/v1/auth/login/',
            {'email': 'owner@acme.test', 'password': 'StrongPassword#2026', 'rememberMe': True},
            format='json',
        )
        self.assertEqual(login_res.status_code, status.HTTP_200_OK)
        csrf_token = login_res.cookies['csrftoken'].value

        # Unauthenticated client gets 401
        anon_res = APIClient().get('/api/v1/auth/me/')
        self.assertEqual(anon_res.status_code, status.HTTP_401_UNAUTHORIZED)

        # Cookie auth unsafe POST without X-CSRFToken must fail with 403
        missing_csrf = csrf_client.post('/api/v1/auth/token/refresh/', {}, format='json')
        self.assertEqual(missing_csrf.status_code, status.HTTP_403_FORBIDDEN)

        # Valid X-CSRFToken header succeeds
        with_csrf = csrf_client.post(
            '/api/v1/auth/token/refresh/',
            {},
            format='json',
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(with_csrf.status_code, status.HTTP_200_OK)

    def test_password_reset_revokes_existing_refresh_tokens_and_blocked_users_fail(self) -> None:
        user = self._register_and_verify()
        login_res = self.client.post(
            '/api/v1/auth/login/',
            {'email': 'owner@acme.test', 'password': 'StrongPassword#2026', 'rememberMe': True},
            format='json',
        )
        old_refresh = login_res.cookies['vantix_refresh'].value
        csrf_val = login_res.cookies['csrftoken'].value

        _, raw_token = PasswordResetToken.issue_for_user(user)
        reset_res = self.client.post(
            '/api/v1/auth/reset-password/',
            {
                'token': raw_token,
                'password': 'BrandNewPassword#2027',
                'confirmPassword': 'BrandNewPassword#2027',
            },
            format='json',
        )
        self.assertEqual(reset_res.status_code, status.HTTP_200_OK)

        # Existing refresh cookie was blacklisted by password reset
        self.client.cookies['vantix_refresh'] = old_refresh
        stale_refresh = self.client.post(
            '/api/v1/auth/token/refresh/',
            {},
            format='json',
            HTTP_X_CSRFTOKEN=csrf_val,
        )
        self.assertEqual(stale_refresh.status_code, status.HTTP_401_UNAUTHORIZED)

        # Suspended / inactive user cannot authenticate
        user.status = User.Status.SUSPENDED
        user.save(update_fields=['status'])
        susp_res = self.client.post(
            '/api/v1/auth/login/',
            {'email': 'owner@acme.test', 'password': 'BrandNewPassword#2027', 'rememberMe': True},
            format='json',
        )
        self.assertEqual(susp_res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(susp_res.json()['code'], 'ACCOUNT_SUSPENDED')


class TenancyAndRbacDatabaseTests(APITestCase):
    def setUp(self) -> None:
        self.owner = User.objects.create_user(
            email='owner@apex.test',
            password='Password#1234',
            first_name='Aarav',
            last_name='Mehta',
            phone='+91 98200 10001',
            email_verified=True,
        )
        self.other_user = User.objects.create_user(
            email='sales@apex.test',
            password='Password#1234',
            first_name='Rohan',
            last_name='Kapoor',
            phone='+91 98200 10002',
            email_verified=True,
        )
        self.outsider = User.objects.create_user(
            email='outsider@other.test',
            password='Password#1234',
            first_name='Priya',
            last_name='Nair',
            phone='+91 98200 10003',
            email_verified=True,
        )
        self.platform_admin = User.objects.create_superuser(
            email='admin@vantix.test',
            password='Password#1234',
            first_name='Vantix',
            last_name='Admin',
        )

    def _auth_client(self, user: User) -> APIClient:
        client = APIClient()
        res = client.post(
            '/api/v1/auth/login/',
            {'email': user.email, 'password': 'Password#1234', 'rememberMe': True},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        token = res.json()['accessToken']
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        return client

    def _create_business(self, client: APIClient, name: str = 'Apex Wholesale Pvt Ltd') -> dict:
        res = client.post(
            '/api/v1/tenants/',
            {
                'name': name,
                'legalName': f'{name} Legal',
                'businessType': 'Wholesale Distributor',
                'category': 'FMCG & Consumer Goods',
                'email': 'ops@apex.test',
                'phone': '+91 22 4000 1234',
                'contactPerson': 'Aarav Mehta',
                'addressLine1': 'Plot 42 MIDC',
                'city': 'Mumbai',
                'state': 'Maharashtra',
                'country': 'India',
                'postalCode': '400093',
                'gstin': '27AABCA1234F1Z5',
                'currency': 'INR',
                'timezone': 'Asia/Kolkata',
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        return res.json()

    def test_tenant_creation_multi_business_switching_and_isolation(self) -> None:
        owner_client = self._auth_client(self.owner)
        t1_bundle = self._create_business(owner_client, 'Apex Distributors')
        t2_bundle = self._create_business(owner_client, 'Metro Pharma Supply')

        t1_id = t1_bundle['tenant']['id']
        t2_id = t2_bundle['tenant']['id']

        # Primary branch + 7 roles + owner membership created cleanly
        self.assertEqual(Branch.objects.filter(tenant_id=t1_id, is_primary=True).count(), 1)
        self.assertEqual(Role.objects.filter(tenant_id=t1_id, is_system=True).count(), 7)
        owner_perms = set(t1_bundle['membership']['permissions'])
        self.assertEqual(owner_perms, set(ALL_PERMISSION_CODES))

        # Switching across both tenants succeeds without re-login
        list_res = owner_client.get('/api/v1/tenants/')
        self.assertEqual(len(list_res.json()), 2)

        t1_res = owner_client.get(f'/api/v1/tenants/{t1_id}/', HTTP_X_TENANT_ID=t1_id)
        t2_res = owner_client.get(f'/api/v1/tenants/{t2_id}/', HTTP_X_TENANT_ID=t2_id)
        self.assertEqual(t1_res.status_code, status.HTTP_200_OK)
        self.assertEqual(t2_res.status_code, status.HTTP_200_OK)

        # Mismatched X-Tenant-ID rejected with 403 TENANT_HEADER_MISMATCH
        mismatch = owner_client.get(f'/api/v1/tenants/{t1_id}/', HTTP_X_TENANT_ID=t2_id)
        self.assertEqual(mismatch.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(mismatch.json()['code'], 'TENANT_HEADER_MISMATCH')

        # Outsider & Platform Admin without membership rejected with 403
        outsider_client = self._auth_client(self.outsider)
        self.assertEqual(
            outsider_client.get(f'/api/v1/tenants/{t1_id}/', HTTP_X_TENANT_ID=t1_id).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        admin_client = self._auth_client(self.platform_admin)
        self.assertEqual(
            admin_client.get(f'/api/v1/tenants/{t1_id}/', HTTP_X_TENANT_ID=t1_id).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Suspended tenant denies workspace access
        Tenant.objects.filter(id=t1_id).update(status=Tenant.Status.SUSPENDED)
        susp = owner_client.get(f'/api/v1/tenants/{t1_id}/', HTTP_X_TENANT_ID=t1_id)
        self.assertEqual(susp.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(susp.json()['code'], 'TENANT_SUSPENDED')

    def test_update_tenant_validation_and_rbac_protections(self) -> None:
        owner_client = self._auth_client(self.owner)
        t1 = self._create_business(owner_client)['tenant']
        t1_id = t1['id']

        # Reject base64 data URL in logoUrl, self-suspension, and protected plan tampering
        bad_logo = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/',
            {'logoUrl': 'data:image/png;base64,iVBOR'},
            format='json',
            HTTP_X_CSRFTOKEN='ignored',
        )
        self.assertEqual(bad_logo.status_code, status.HTTP_400_BAD_REQUEST)

        bad_suspend = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/',
            {'status': 'suspended'},
            format='json',
        )
        self.assertEqual(bad_suspend.status_code, status.HTTP_400_BAD_REQUEST)

        bad_protected = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/',
            {'planName': 'Enterprise'},
            format='json',
        )
        self.assertEqual(bad_protected.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid nested/flat update succeeds
        good_patch = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/',
            {
                'legalName': 'Apex Wholesale Holdings Pvt Ltd',
                'address': {
                    'addressLine1': 'Plot 99 BKC',
                    'city': 'Mumbai',
                    'state': 'Maharashtra',
                    'country': 'India',
                    'postalCode': '400051',
                },
            },
            format='json',
        )
        self.assertEqual(good_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(good_patch.json()['legalName'], 'Apex Wholesale Holdings Pvt Ltd')

        # Owner role protected permissions cannot be stripped
        owner_role = Role.objects.get(tenant_id=t1_id, is_owner_role=True)
        strip_owner = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/roles/{owner_role.id}/permissions/',
            {'permissions': ['products.view']},
            format='json',
        )
        self.assertEqual(strip_owner.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(strip_owner.json()['code'], 'OWNER_PROTECTED_PERMISSION')

        # Create & duplicate custom role, enforce inactive role block
        custom_res = owner_client.post(
            f'/api/v1/tenants/{t1_id}/roles/',
            {'name': 'Auditor', 'description': 'Read only', 'permissions': ['employees.view']},
            format='json',
        )
        self.assertEqual(custom_res.status_code, status.HTTP_201_CREATED)
        custom_role_id = custom_res.json()['id']

        dup_res = owner_client.post(
            f'/api/v1/tenants/{t1_id}/roles/{custom_role_id}/duplicate/',
            {},
            format='json',
        )
        self.assertEqual(dup_res.status_code, status.HTTP_201_CREATED)
        self.assertIn('(Copy)', dup_res.json()['name'])

    def test_invitations_employee_update_and_rbac_enforcement(self) -> None:
        owner_client = self._auth_client(self.owner)
        t1_id = self._create_business(owner_client)['tenant']['id']
        sales_role = Role.objects.get(tenant_id=t1_id, name='Sales Executive')

        # Invite other_user
        mail.outbox.clear()
        inv_res = owner_client.post(
            f'/api/v1/tenants/{t1_id}/invitations/',
            {
                'inviteeName': 'Rohan Kapoor',
                'inviteeEmail': self.other_user.email,
                'inviteePhone': '+91 98200 10002',
                'department': 'Sales',
                'roleId': str(sales_role.id),
            },
            format='json',
        )
        self.assertEqual(inv_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(inv_res.json()['deliveryStatus'], 'sent')
        self.assertIn('****', inv_res.json()['inviteCode'])
        self.assertEqual(len(mail.outbox), 1)
        code_match = re.search(r'(INV-[A-Za-z0-9_-]+)', mail.outbox[0].body)
        self.assertIsNotNone(code_match)
        assert code_match is not None
        invite_code = code_match.group(1)

        # Wrong user cannot accept another user's private invitation
        outsider_client = self._auth_client(self.outsider)
        self.assertEqual(
            outsider_client.post(f'/api/v1/invitations/{invite_code}/accept/', {}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Target user accepts cleanly
        other_client = self._auth_client(self.other_user)
        accept_res = other_client.post(f'/api/v1/invitations/{invite_code}/accept/', {}, format='json')
        self.assertEqual(accept_res.status_code, status.HTTP_200_OK)

        # Sales Executive lacks roles.create -> 403
        denied_role = other_client.post(
            f'/api/v1/tenants/{t1_id}/roles/',
            {'name': 'HackerRole', 'description': 'Forbidden'},
            format='json',
            HTTP_X_TENANT_ID=t1_id,
        )
        self.assertEqual(denied_role.status_code, status.HTTP_403_FORBIDDEN)

        # Owner updates employee fullName & phone via compatible PATCH /employees/{id}/
        emp_membership = BusinessMembership.objects.get(user=self.other_user, tenant_id=t1_id)
        emp_patch = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/employees/{emp_membership.id}/',
            {
                'fullName': 'Rohan V. Kapoor',
                'phone': '+91 99999 88888',
                'department': 'Enterprise Sales',
                'roleId': str(sales_role.id),
            },
            format='json',
        )
        self.assertEqual(emp_patch.status_code, status.HTTP_200_OK)
        self.assertEqual(emp_patch.json()['fullName'], 'Rohan V. Kapoor')
        self.other_user.refresh_from_db()
        self.assertEqual(self.other_user.full_name, 'Rohan V. Kapoor')
        self.assertEqual(self.other_user.phone, '+91 99999 88888')

        # System roles cannot be deactivated
        sys_deactivate = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/roles/{sales_role.id}/',
            {'isActive': False},
            format='json',
        )
        self.assertEqual(sys_deactivate.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(sys_deactivate.json()['code'], 'SYSTEM_ROLE_PROTECTED')

        # Reassigning to a custom role and deactivating that custom role blocks next workspace access
        custom_role_res = owner_client.post(
            f'/api/v1/tenants/{t1_id}/roles/',
            {'name': 'Temp Reviewer', 'description': 'Temporary access', 'permissions': ['employees.view']},
            format='json',
        )
        self.assertEqual(custom_role_res.status_code, status.HTTP_201_CREATED)
        custom_role_id = custom_role_res.json()['id']

        reassign_res = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/employees/{emp_membership.id}/',
            {'roleId': custom_role_id},
            format='json',
        )
        self.assertEqual(reassign_res.status_code, status.HTTP_200_OK)

        deactivate_custom = owner_client.patch(
            f'/api/v1/tenants/{t1_id}/roles/{custom_role_id}/',
            {'isActive': False},
            format='json',
        )
        self.assertEqual(deactivate_custom.status_code, status.HTTP_200_OK)

        blocked_inactive = other_client.get(f'/api/v1/tenants/{t1_id}/', HTTP_X_TENANT_ID=t1_id)
        self.assertEqual(blocked_inactive.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(blocked_inactive.json()['code'], 'ROLE_INACTIVE')

        # Expired invitation rejected cleanly
        expired_raw_code, expired_hash, expired_masked = BusinessInvitation.build_token_pair()
        expired_inv = BusinessInvitation.objects.create(
            tenant_id=t1_id,
            invitee_name='Late User',
            invitee_email=self.outsider.email,
            role=Role.objects.get(tenant_id=t1_id, name='Delivery Staff'),
            invited_by=self.owner,
            invite_code=expired_masked,
            token_hash=expired_hash,
            expires_at=timezone.now() - timedelta(hours=1),
        )
        exp_res = outsider_client.post(
            f'/api/v1/invitations/{expired_raw_code}/accept/',
            {},
            format='json',
        )
        self.assertEqual(exp_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(exp_res.json()['code'], 'INVITATION_NOT_PENDING')
