"""
Tests for SMTP configuration, transactional registration email delivery,
resend verification rate limiting, expiration, and failure rollback.
"""

from datetime import timedelta
from io import StringIO
import logging
import smtplib
from unittest.mock import MagicMock, patch

from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import EmailVerificationCode, User, hash_secret_token
from shared.utilities.email import build_email_settings, format_sender_address


def _memory_env(values: dict[str, object]):
    def _cfg(key: str, default=None, cast=None):
        val = values.get(key, default)
        if cast is not None and val is not None:
            if cast is bool and isinstance(val, str):
                return val.strip().lower() in ('1', 'true', 'yes', 'on')
            return cast(val)
        return val

    return _cfg


class EmailConfigurationTests(SimpleTestCase):
    def test_sender_formatting_and_tls_env_loading(self) -> None:
        self.assertEqual(
            format_sender_address('noreply@vantix.example', 'Vantix Wholesale OS'),
            'Vantix Wholesale OS <noreply@vantix.example>',
        )
        self.assertEqual(
            format_sender_address('Custom Name <ops@vantix.example>', 'Ignored'),
            'Custom Name <ops@vantix.example>',
        )

        cfg = build_email_settings(
            _memory_env(
                {
                    'EMAIL_HOST': 'smtp.resend.com',
                    'EMAIL_PORT': '587',
                    'EMAIL_HOST_USER': 'resend',
                    'EMAIL_HOST_PASSWORD': 'secret-value-never-hardcoded',
                    'EMAIL_USE_TLS': 'True',
                    'EMAIL_USE_SSL': 'False',
                    'DEFAULT_FROM_NAME': 'Vantix Wholesale OS',
                    'DEFAULT_FROM_EMAIL': 'no-reply@vantix.example',
                }
            ),
            production=True,
        )
        self.assertEqual(cfg['EMAIL_BACKEND'], 'django.core.mail.backends.smtp.EmailBackend')
        self.assertEqual(cfg['EMAIL_HOST'], 'smtp.resend.com')
        self.assertEqual(cfg['EMAIL_PORT'], 587)
        self.assertTrue(cfg['EMAIL_USE_TLS'])
        self.assertFalse(cfg['EMAIL_USE_SSL'])
        self.assertEqual(cfg['DEFAULT_FROM_EMAIL'], 'Vantix Wholesale OS <no-reply@vantix.example>')

    def test_production_rejects_console_or_missing_smtp_host_and_conflicting_tls(self) -> None:
        with self.assertRaises(ImproperlyConfigured):
            build_email_settings(
                _memory_env(
                    {
                        'DJANGO_EMAIL_BACKEND': 'django.core.mail.backends.console.EmailBackend',
                        'EMAIL_HOST': 'smtp.example.com',
                        'DEFAULT_FROM_EMAIL': 'no-reply@example.com',
                    }
                ),
                production=True,
            )

        with self.assertRaises(ImproperlyConfigured):
            build_email_settings(
                _memory_env({'DEFAULT_FROM_EMAIL': 'no-reply@example.com'}),
                production=True,
            )

        with self.assertRaises(ImproperlyConfigured):
            build_email_settings(
                _memory_env(
                    {
                        'EMAIL_HOST': 'smtp.example.com',
                        'DEFAULT_FROM_EMAIL': 'no-reply@example.com',
                        'EMAIL_USE_TLS': 'True',
                        'EMAIL_USE_SSL': 'True',
                    }
                ),
                production=False,
            )

    @override_settings(
        EMAIL_HOST='smtp.gmail.com',
        EMAIL_PORT=587,
        EMAIL_HOST_USER='sender@example.test',
        EMAIL_HOST_PASSWORD='secret-app-password',
        EMAIL_USE_TLS=True,
        DEFAULT_FROM_EMAIL='Vantix Wholesale OS <sender@example.test>',
    )
    def test_send_test_email_command_validates_sends_and_never_prints_password(self) -> None:
        out = StringIO()
        call_command('send_test_email', 'target@example.test', stdout=out)
        output_text = out.getvalue()
        self.assertIn('Provider accepted diagnostic message for target@example.test', output_text)
        self.assertNotIn('secret-app-password', output_text)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ['target@example.test'])

        with self.assertRaises(CommandError):
            call_command('send_test_email', 'not-an-email', stdout=StringIO())

        with override_settings(EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend'):
            with patch('smtplib.SMTP', side_effect=smtplib.SMTPAuthenticationError(535, b'Bad creds')):
                with self.assertRaises(CommandError) as ctx:
                    call_command('send_test_email', 'target@example.test', stdout=StringIO())
                self.assertIn('EMAIL_DELIVERY_FAILED', str(ctx.exception))
                self.assertNotIn('secret-app-password', str(ctx.exception))


class RegistrationEmailDeliveryDatabaseTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        mail.outbox.clear()
        self.client = APIClient()

    def tearDown(self) -> None:
        cache.clear()
        mail.outbox.clear()

    def _register_payload(self, email: str = 'verify.user@vantix.test') -> dict:
        return {
            'fullName': 'Kavya Nair',
            'email': email,
            'phone': '+91 98200 12345',
            'password': 'StrongPassword#2026',
            'confirmPassword': 'StrongPassword#2026',
            'acceptTerms': True,
        }

    @override_settings(
        DEFAULT_FROM_EMAIL='Vantix Wholesale OS <no-reply@vantix.test>',
        EMAIL_VERIFICATION_CODE_TTL_MINUTES=15,
    )
    def test_successful_registration_email_delivery_and_hashing(self) -> None:
        with self.assertLogs('apps.accounts.email', level=logging.INFO) as captured_logs:
            res = self.client.post('/api/v1/auth/register/', self._register_payload(), format='json')

        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        data = res.json()
        self.assertTrue(data['verificationRequired'])
        self.assertEqual(data['user']['email'], 'verify.user@vantix.test')
        self.assertFalse(data['user']['emailVerified'])

        self.assertEqual(len(mail.outbox), 1)
        sent_msg = mail.outbox[0]
        self.assertEqual(sent_msg.from_email, 'Vantix Wholesale OS <no-reply@vantix.test>')
        self.assertEqual(sent_msg.to, ['verify.user@vantix.test'])
        self.assertIn('expires in 15 minutes', sent_msg.body)

        user = User.objects.get(email='verify.user@vantix.test')
        otp_record = EmailVerificationCode.objects.get(user=user, used_at__isnull=True)
        self.assertEqual(len(otp_record.code_hash), 64)

        # Extract the 6-digit code delivered in the email and verify DB stores only its hash
        import re

        match = re.search(r'\b(\d{6})\b', sent_msg.body)
        self.assertIsNotNone(match)
        assert match is not None
        raw_code = match.group(1)
        self.assertNotEqual(otp_record.code_hash, raw_code)
        self.assertEqual(otp_record.code_hash, hash_secret_token(raw_code))
        self.assertNotIn(raw_code, sent_msg.subject)

        # Logs confirm delivery success and never contain the OTP code
        joined_logs = '\n'.join(captured_logs.output)
        self.assertIn('Email delivered (email_verification)', joined_logs)
        self.assertNotIn(raw_code, joined_logs)

        verify_res = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': 'verify.user@vantix.test', 'code': raw_code},
            format='json',
        )
        self.assertEqual(verify_res.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)

    @override_settings(
        EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend',
        EMAIL_HOST='smtp.test.local',
        EMAIL_PORT=587,
        EMAIL_HOST_USER='smtp-user',
        EMAIL_HOST_PASSWORD='super-secret-smtp-password',
        EMAIL_USE_TLS=True,
        DEFAULT_FROM_EMAIL='Vantix Wholesale OS <no-reply@vantix.test>',
    )
    def test_invalid_smtp_credentials_fails_safely_and_rolls_back_registration(self) -> None:
        mock_smtp = MagicMock()
        mock_smtp.login.side_effect = smtplib.SMTPAuthenticationError(
            535,
            b'5.7.8 Authentication credentials invalid',
        )

        with patch('smtplib.SMTP', return_value=mock_smtp):
            with self.assertLogs('apps.accounts.email', level=logging.ERROR) as captured_logs:
                res = self.client.post(
                    '/api/v1/auth/register/',
                    self._register_payload('authfail@vantix.test'),
                    format='json',
                )

        self.assertEqual(res.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        payload = res.json()
        self.assertEqual(payload['code'], 'EMAIL_DELIVERY_FAILED')
        self.assertNotIn('535', payload['message'])
        self.assertNotIn('super-secret-smtp-password', payload['message'])
        self.assertFalse(User.objects.filter(email='authfail@vantix.test').exists())
        self.assertEqual(EmailVerificationCode.objects.count(), 0)

        joined_logs = '\n'.join(captured_logs.output)
        self.assertIn('SMTP authentication error', joined_logs)
        self.assertNotIn('super-secret-smtp-password', joined_logs)

    @override_settings(
        EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend',
        EMAIL_HOST='smtp.unreachable.local',
        EMAIL_PORT=587,
        EMAIL_HOST_USER='smtp-user',
        EMAIL_HOST_PASSWORD='super-secret-smtp-password',
        EMAIL_USE_TLS=True,
        EMAIL_TIMEOUT=5,
        DEFAULT_FROM_EMAIL='Vantix Wholesale OS <no-reply@vantix.test>',
    )
    def test_smtp_connection_and_timeout_failures_roll_back_and_allow_retry(self) -> None:
        with patch('smtplib.SMTP', side_effect=smtplib.SMTPConnectError(421, b'Cannot connect')):
            res_conn = self.client.post(
                '/api/v1/auth/register/',
                self._register_payload('retry@vantix.test'),
                format='json',
            )
        self.assertEqual(res_conn.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(res_conn.json()['code'], 'EMAIL_DELIVERY_FAILED')
        self.assertFalse(User.objects.filter(email='retry@vantix.test').exists())

        with patch('smtplib.SMTP', side_effect=TimeoutError('SMTP socket timed out')):
            res_timeout = self.client.post(
                '/api/v1/auth/register/',
                self._register_payload('retry@vantix.test'),
                format='json',
            )
        self.assertEqual(res_timeout.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(res_timeout.json()['code'], 'EMAIL_DELIVERY_FAILED')
        self.assertFalse(User.objects.filter(email='retry@vantix.test').exists())

        # Once SMTP recovers, retrying registration with the same email succeeds cleanly
        mock_smtp = MagicMock()
        with patch('smtplib.SMTP', return_value=mock_smtp):
            res_ok = self.client.post(
                '/api/v1/auth/register/',
                self._register_payload('retry@vantix.test'),
                format='json',
            )
        self.assertEqual(res_ok.status_code, status.HTTP_201_CREATED)
        self.assertTrue(User.objects.filter(email='retry@vantix.test', email_verified=False).exists())
        mock_smtp.sendmail.assert_called_once()

    @override_settings(
        EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend',
        EMAIL_HOST='',
        DEFAULT_FROM_EMAIL='Vantix Wholesale OS <no-reply@vantix.test>',
    )
    def test_missing_smtp_host_does_not_report_false_success(self) -> None:
        res = self.client.post(
            '/api/v1/auth/register/',
            self._register_payload('nohost@vantix.test'),
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(res.json()['code'], 'EMAIL_DELIVERY_FAILED')
        self.assertFalse(User.objects.filter(email='nohost@vantix.test').exists())

    def test_resend_verification_invalidates_previous_code_and_preserves_on_failure(self) -> None:
        import re

        reg_res = self.client.post(
            '/api/v1/auth/register/',
            self._register_payload('resend@vantix.test'),
            format='json',
        )
        self.assertEqual(reg_res.status_code, status.HTTP_201_CREATED)
        first_code = re.search(r'\b(\d{6})\b', mail.outbox[0].body).group(1)

        # If resend delivery fails, existing verification code must stay valid
        with override_settings(
            EMAIL_BACKEND='django.core.mail.backends.smtp.EmailBackend',
            EMAIL_HOST='smtp.test.local',
        ):
            with patch('smtplib.SMTP', side_effect=OSError('Network down')):
                fail_resend = self.client.post(
                    '/api/v1/auth/resend-verification/',
                    {'email': 'resend@vantix.test'},
                    format='json',
                )
        self.assertEqual(fail_resend.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        user = User.objects.get(email='resend@vantix.test')
        active_after_fail = EmailVerificationCode.objects.get(user=user, used_at__isnull=True)
        self.assertEqual(active_after_fail.code_hash, hash_secret_token(first_code))

        # Successful resend invalidates the first code and issues a new working code
        resend_res = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'resend@vantix.test'},
            format='json',
        )
        self.assertEqual(resend_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)
        second_code = re.search(r'\b(\d{6})\b', mail.outbox[1].body).group(1)
        self.assertNotEqual(first_code, second_code)

        old_attempt = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': 'resend@vantix.test', 'code': first_code},
            format='json',
        )
        self.assertEqual(old_attempt.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(old_attempt.json()['code'], 'INVALID_VERIFICATION_CODE')

        new_attempt = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': 'resend@vantix.test', 'code': second_code},
            format='json',
        )
        self.assertEqual(new_attempt.status_code, status.HTTP_200_OK)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)

    def test_expired_verification_code_rejected_and_can_be_reissued(self) -> None:
        import re

        self.client.post(
            '/api/v1/auth/register/',
            self._register_payload('expired@vantix.test'),
            format='json',
        )
        first_code = re.search(r'\b(\d{6})\b', mail.outbox[0].body).group(1)
        user = User.objects.get(email='expired@vantix.test')
        EmailVerificationCode.objects.filter(user=user, used_at__isnull=True).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )

        expired_res = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': 'expired@vantix.test', 'code': first_code},
            format='json',
        )
        self.assertEqual(expired_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(expired_res.json()['code'], 'VERIFICATION_CODE_EXPIRED')
        user.refresh_from_db()
        self.assertFalse(user.email_verified)

        resend_res = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'expired@vantix.test'},
            format='json',
        )
        self.assertEqual(resend_res.status_code, status.HTTP_200_OK)
        fresh_code = re.search(r'\b(\d{6})\b', mail.outbox[1].body).group(1)
        ok_res = self.client.post(
            '/api/v1/auth/verify-email/',
            {'email': 'expired@vantix.test', 'code': fresh_code},
            format='json',
        )
        self.assertEqual(ok_res.status_code, status.HTTP_200_OK)

    @override_settings(
        EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS=60,
        EMAIL_VERIFICATION_MAX_RESENDS_PER_HOUR=2,
    )
    def test_resend_verification_rate_limiting(self) -> None:
        self.client.post(
            '/api/v1/auth/register/',
            self._register_payload('ratelimit@vantix.test'),
            format='json',
        )

        # First resend after registration succeeds
        first_resend = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'ratelimit@vantix.test'},
            format='json',
        )
        self.assertEqual(first_resend.status_code, status.HTTP_200_OK)

        # Immediate second resend triggers cooldown (429)
        rapid_resend = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'ratelimit@vantix.test'},
            format='json',
        )
        self.assertEqual(rapid_resend.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(rapid_resend.json()['code'], 'VERIFICATION_RESEND_RATE_LIMITED')

        # Even if cache is cleared, DB-backed cooldown blocks rapid retries
        cache.clear()
        db_cooldown_resend = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'ratelimit@vantix.test'},
            format='json',
        )
        self.assertEqual(db_cooldown_resend.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

        # Simulate cooldown expiry by aging code timestamps within the same hour
        user = User.objects.get(email='ratelimit@vantix.test')
        EmailVerificationCode.objects.filter(user=user).update(
            created_at=timezone.now() - timedelta(minutes=5)
        )
        second_resend = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'ratelimit@vantix.test'},
            format='json',
        )
        self.assertEqual(second_resend.status_code, status.HTTP_200_OK)

        # After 2 resends in the hour (max=2), aging beyond cooldown still hits hourly cap
        cache.clear()
        EmailVerificationCode.objects.filter(user=user).update(
            created_at=timezone.now() - timedelta(minutes=5)
        )
        hourly_cap_res = self.client.post(
            '/api/v1/auth/resend-verification/',
            {'email': 'ratelimit@vantix.test'},
            format='json',
        )
        self.assertEqual(hourly_cap_res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(hourly_cap_res.json()['code'], 'VERIFICATION_RESEND_RATE_LIMITED')
