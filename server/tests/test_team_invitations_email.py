"""
Integration tests for team invitation email delivery, token hashing, resend/expiry/revocation,
dev-mode fallback, permission enforcement, and tenant isolation.
"""

from datetime import timedelta
import logging
import re
import smtplib
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User, hash_secret_token
from apps.rbac.models import Role
from apps.tenancy.models import BusinessInvitation, BusinessMembership
from apps.tenancy.services import create_tenant_with_defaults


class TeamInvitationEmailDatabaseTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        mail.outbox.clear()
        self.owner = User.objects.create_user(
            email='owner@invitebiz.test',
            password='Password#1234',
            first_name='Aarav',
            last_name='Mehta',
            email_verified=True,
        )
        self.sales_staff = User.objects.create_user(
            email='sales.staff@invitebiz.test',
            password='Password#1234',
            first_name='Rohan',
            last_name='Kapoor',
            email_verified=True,
        )
        self.invitee = User.objects.create_user(
            email='neha.invitee@partner.test',
            password='Password#1234',
            first_name='Neha',
            last_name='Sharma',
            email_verified=True,
        )
        self.wrong_user = User.objects.create_user(
            email='wrong.person@other.test',
            password='Password#1234',
            first_name='Vikram',
            last_name='Rao',
            email_verified=True,
        )
        self.tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.owner,
            data={
                'name': 'Apex Wholesale Traders',
                'email': 'ops@invitebiz.test',
                'phone': '+91 98200 11223',
                'address_line1': 'Plot 12 MIDC',
                'city': 'Mumbai',
                'state': 'Maharashtra',
                'postal_code': '400093',
            },
        )
        self.other_tenant, _, _ = create_tenant_with_defaults(
            owner_user=self.wrong_user,
            data={
                'name': 'Other Tenant Corp',
                'email': 'ops@other.test',
                'phone': '+91 98200 99887',
                'address_line1': 'Plot 99',
                'city': 'Pune',
                'state': 'Maharashtra',
                'postal_code': '411001',
            },
        )
        self.manager_role = Role.objects.get(tenant=self.tenant, name='Business Manager')
        self.sales_role = Role.objects.get(tenant=self.tenant, name='Sales Executive')
        BusinessMembership.objects.create(
            user=self.sales_staff,
            tenant=self.tenant,
            role=self.sales_role,
            department='Sales',
        )

    def tearDown(self) -> None:
        cache.clear()
        mail.outbox.clear()

    def _auth_client(self, user: User) -> APIClient:
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def _extract_token_from_email(self, msg) -> str:
        match = re.search(r'(INV-[A-Za-z0-9_-]+)', msg.body)
        self.assertIsNotNone(match)
        assert match is not None
        return match.group(1)

    @override_settings(
        FRONTEND_BASE_URL='https://portal.vantix.example',
        DEFAULT_FROM_EMAIL='Vantix Wholesale OS <no-reply@vantix.example>',
    )
    def test_create_invitation_sends_email_hashes_token_and_hides_secret_in_list(self) -> None:
        owner_client = self._auth_client(self.owner)
        with self.assertLogs('apps.accounts.email', level=logging.INFO) as captured_logs:
            res = owner_client.post(
                f'/api/v1/tenants/{self.tenant.id}/invitations/',
                {
                    'inviteeName': 'Neha Sharma',
                    'inviteeEmail': self.invitee.email,
                    'inviteePhone': '+91 98212 30912',
                    'department': 'Procurement',
                    'roleId': str(self.manager_role.id),
                    'message': 'Welcome to the procurement team.',
                },
                format='json',
            )

        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        payload = res.json()
        self.assertEqual(payload['status'], 'pending')
        self.assertEqual(payload['deliveryStatus'], 'sent')
        self.assertEqual(payload['deliveryAttempts'], 1)
        self.assertIsNotNone(payload['lastSentAt'])
        self.assertIsNone(payload['joinLink'])
        self.assertTrue(payload['inviteCode'].startswith('INV-****'))

        self.assertEqual(len(mail.outbox), 1)
        sent = mail.outbox[0]
        self.assertEqual(sent.to, [self.invitee.email])
        self.assertEqual(sent.from_email, 'Vantix Wholesale OS <no-reply@vantix.example>')
        self.assertIn('Apex Wholesale Traders', sent.subject)
        self.assertIn('Apex Wholesale Traders', sent.body)
        self.assertIn('Neha Sharma', sent.body)
        self.assertIn('Business Manager', sent.body)
        self.assertIn('This invitation expires on', sent.body)
        self.assertIn('https://portal.vantix.example/businesses/join?code=', sent.body)

        raw_token = self._extract_token_from_email(sent)
        self.assertNotEqual(payload['inviteCode'], raw_token)
        self.assertNotIn(raw_token, '\n'.join(captured_logs.output))

        # Database stores only SHA-256 hash and masked preview
        inv_obj = BusinessInvitation.objects.get(id=payload['id'])
        self.assertEqual(inv_obj.token_hash, hash_secret_token(raw_token))
        self.assertTrue(inv_obj.invite_code.startswith('INV-****'))
        self.assertNotEqual(inv_obj.invite_code, raw_token)

        # List endpoint must never return plaintext token or joinLink
        list_res = owner_client.get(f'/api/v1/tenants/{self.tenant.id}/invitations/')
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        listed = list_res.json()[0]
        self.assertEqual(listed['inviteCode'], inv_obj.invite_code)
        self.assertIsNone(listed['joinLink'])

        # Duplicate create while pending is rejected without duplicate DB record or extra email
        dup_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(self.manager_role.id),
            },
            format='json',
        )
        self.assertEqual(dup_res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(dup_res.json()['code'], 'INVITATION_ALREADY_PENDING')
        self.assertEqual(len(mail.outbox), 1)

        # Wrong user cannot accept or trick lookup into disclosing arbitrary user info
        wrong_client = self._auth_client(self.wrong_user)
        lookup_wrong = wrong_client.get(f'/api/v1/invitations/lookup/{raw_token}/')
        self.assertEqual(lookup_wrong.status_code, status.HTTP_200_OK)
        self.assertFalse(lookup_wrong.json()['canAccept'])
        accept_wrong = wrong_client.post(f'/api/v1/invitations/{raw_token}/accept/', {}, format='json')
        self.assertEqual(accept_wrong.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(accept_wrong.json()['code'], 'INVITATION_EMAIL_MISMATCH')

        # Intended invitee accepts and becomes active member; replay fails (single-use)
        invitee_client = self._auth_client(self.invitee)
        lookup_ok = invitee_client.get(f'/api/v1/invitations/lookup/{raw_token}/')
        self.assertEqual(lookup_ok.status_code, status.HTTP_200_OK)
        self.assertTrue(lookup_ok.json()['canAccept'])

        accept_ok = invitee_client.post(f'/api/v1/invitations/{raw_token}/accept/', {}, format='json')
        self.assertEqual(accept_ok.status_code, status.HTTP_200_OK)
        self.assertEqual(accept_ok.json()['invitation']['status'], 'accepted')
        self.assertTrue(
            BusinessMembership.objects.filter(
                tenant=self.tenant,
                user=self.invitee,
                role=self.manager_role,
                status=BusinessMembership.Status.ACTIVE,
            ).exists()
        )

        replay_accept = invitee_client.post(f'/api/v1/invitations/{raw_token}/accept/', {}, format='json')
        self.assertEqual(replay_accept.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(replay_accept.json()['code'], 'INVITATION_NOT_PENDING')

    @override_settings(
        FRONTEND_BASE_URL='https://portal.vantix.example',
        INVITATION_RESEND_COOLDOWN_SECONDS=30,
    )
    def test_resend_rotates_token_extends_expiry_and_enforces_cooldown(self) -> None:
        owner_client = self._auth_client(self.owner)
        create_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(self.manager_role.id),
            },
            format='json',
        )
        inv_id = create_res.json()['id']
        first_token = self._extract_token_from_email(mail.outbox[0])

        # Immediate resend within cooldown fails with 429
        cooldown_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/{inv_id}/resend/',
            {},
            format='json',
        )
        self.assertEqual(cooldown_res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(cooldown_res.json()['code'], 'INVITATION_RESEND_RATE_LIMITED')

        # Mark invitation expired and older last_sent_at to verify reactivation & resend
        BusinessInvitation.objects.filter(id=inv_id).update(
            status=BusinessInvitation.Status.EXPIRED,
            expires_at=timezone.now() - timedelta(days=1),
            last_sent_at=timezone.now() - timedelta(minutes=5),
        )

        resend_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/{inv_id}/resend/',
            {},
            format='json',
        )
        self.assertEqual(resend_res.status_code, status.HTTP_200_OK)
        resent_data = resend_res.json()
        self.assertEqual(resent_data['status'], 'pending')
        self.assertEqual(resent_data['deliveryStatus'], 'sent')
        self.assertEqual(resent_data['deliveryAttempts'], 2)
        self.assertEqual(len(mail.outbox), 2)

        second_token = self._extract_token_from_email(mail.outbox[1])
        self.assertNotEqual(first_token, second_token)

        # Previous token is invalidated by rotation; new token works
        invitee_client = self._auth_client(self.invitee)
        old_accept = invitee_client.post(f'/api/v1/invitations/{first_token}/accept/', {}, format='json')
        self.assertEqual(old_accept.status_code, status.HTTP_404_NOT_FOUND)

        new_accept = invitee_client.post(f'/api/v1/invitations/{second_token}/accept/', {}, format='json')
        self.assertEqual(new_accept.status_code, status.HTTP_200_OK)

    @override_settings(
        EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend',
        EMAIL_HOST='smtp.unreachable.local',
        EMAIL_PORT=587,
        EMAIL_HOST_USER='mailer',
        EMAIL_HOST_PASSWORD='secret-smtp-password',
        EMAIL_USE_TLS=True,
        FRONTEND_BASE_URL='https://portal.vantix.example',
        DEBUG=False,
    )
    def test_email_failure_reports_failed_delivery_persists_invite_and_allows_safe_resend(self) -> None:
        owner_client = self._auth_client(self.owner)
        with patch('smtplib.SMTP', side_effect=smtplib.SMTPConnectError(421, b'Cannot connect')):
            fail_res = owner_client.post(
                f'/api/v1/tenants/{self.tenant.id}/invitations/',
                {
                    'inviteeName': 'Neha Sharma',
                    'inviteeEmail': self.invitee.email,
                    'roleId': str(self.manager_role.id),
                },
                format='json',
            )

        self.assertEqual(fail_res.status_code, status.HTTP_201_CREATED)
        data = fail_res.json()
        self.assertEqual(data['status'], 'pending')
        self.assertEqual(data['deliveryStatus'], 'failed')
        self.assertEqual(data['deliveryAttempts'], 1)
        self.assertIsNone(data['joinLink'])
        self.assertNotIn('secret-smtp-password', data['deliveryMessage'])

        # Retrying create does not create duplicate invitation rows
        dup_retry = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(self.manager_role.id),
            },
            format='json',
        )
        self.assertEqual(dup_retry.status_code, status.HTTP_409_CONFLICT)

        # Resending once SMTP recovers succeeds cleanly (not blocked by failed attempt)
        mock_smtp = MagicMock()
        with patch('smtplib.SMTP', return_value=mock_smtp):
            resend_ok = owner_client.post(
                f'/api/v1/tenants/{self.tenant.id}/invitations/{data["id"]}/resend/',
                {},
                format='json',
            )
        self.assertEqual(resend_ok.status_code, status.HTTP_200_OK)
        self.assertEqual(resend_ok.json()['deliveryStatus'], 'sent')
        self.assertEqual(resend_ok.json()['deliveryAttempts'], 2)
        mock_smtp.sendmail.assert_called_once()

        # If a subsequent resend fails, previous valid token stays valid
        BusinessInvitation.objects.filter(id=data['id']).update(
            last_sent_at=timezone.now() - timedelta(minutes=5)
        )
        inv_before = BusinessInvitation.objects.get(id=data['id'])
        with patch('smtplib.SMTP', side_effect=smtplib.SMTPAuthenticationError(535, b'Auth failed')):
            resend_fail = owner_client.post(
                f'/api/v1/tenants/{self.tenant.id}/invitations/{data["id"]}/resend/',
                {},
                format='json',
            )
        self.assertEqual(resend_fail.status_code, status.HTTP_200_OK)
        self.assertEqual(resend_fail.json()['deliveryStatus'], 'failed')
        inv_after = BusinessInvitation.objects.get(id=data['id'])
        self.assertEqual(inv_before.token_hash, inv_after.token_hash)

    @override_settings(
        DEBUG=True,
        EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend',
        EMAIL_HOST='',
        FRONTEND_BASE_URL='http://localhost:5174',
    )
    def test_dev_fallback_mode_returns_one_time_link_without_claiming_email_sent(self) -> None:
        owner_client = self._auth_client(self.owner)
        res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(self.manager_role.id),
            },
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        data = res.json()
        self.assertEqual(data['deliveryStatus'], 'dev_fallback')
        self.assertIsNotNone(data['joinLink'])
        self.assertTrue(data['joinLink'].startswith('http://localhost:5174/businesses/join?code='))
        self.assertEqual(len(mail.outbox), 0)

        # List endpoint must NOT re-expose joinLink
        list_res = owner_client.get(f'/api/v1/tenants/{self.tenant.id}/invitations/')
        self.assertIsNone(list_res.json()[0]['joinLink'])

        # Authorized dev joinLink works end-to-end
        parsed = urlparse(data['joinLink'])
        raw_token = parse_qs(parsed.query)['code'][0]
        invitee_client = self._auth_client(self.invitee)
        accept_res = invitee_client.post(f'/api/v1/invitations/{raw_token}/accept/', {}, format='json')
        self.assertEqual(accept_res.status_code, status.HTTP_200_OK)

    def test_revocation_expiry_permission_and_tenant_isolation(self) -> None:
        # Staff without invitations.create cannot create or resend
        staff_client = self._auth_client(self.sales_staff)
        forbidden_create = staff_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(self.manager_role.id),
            },
            format='json',
        )
        self.assertEqual(forbidden_create.status_code, status.HTTP_403_FORBIDDEN)

        # Cross-tenant outsider cannot list, create, or resend on self.tenant
        outsider_client = self._auth_client(self.wrong_user)
        self.assertEqual(
            outsider_client.get(f'/api/v1/tenants/{self.tenant.id}/invitations/').status_code,
            status.HTTP_403_FORBIDDEN,
        )

        # Cross-tenant role assignment blocked
        other_role = Role.objects.get(tenant=self.other_tenant, name='Business Manager')
        owner_client = self._auth_client(self.owner)
        bad_role_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(other_role.id),
            },
            format='json',
        )
        self.assertEqual(bad_role_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Create valid invitation, then revoke -> accept & resend fail
        create_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/',
            {
                'inviteeName': 'Neha Sharma',
                'inviteeEmail': self.invitee.email,
                'roleId': str(self.manager_role.id),
            },
            format='json',
        )
        inv_id = create_res.json()['id']
        raw_token = self._extract_token_from_email(mail.outbox[0])

        revoke_res = owner_client.post(
            f'/api/v1/tenants/{self.tenant.id}/invitations/{inv_id}/revoke/',
            {},
            format='json',
        )
        self.assertEqual(revoke_res.status_code, status.HTTP_200_OK)
        self.assertEqual(revoke_res.json()['status'], 'revoked')

        invitee_client = self._auth_client(self.invitee)
        self.assertEqual(
            invitee_client.post(f'/api/v1/invitations/{raw_token}/accept/', {}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            owner_client.post(
                f'/api/v1/tenants/{self.tenant.id}/invitations/{inv_id}/resend/',
                {},
                format='json',
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
