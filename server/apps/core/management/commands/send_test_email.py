"""
Safe SMTP email diagnostic management command.

Usage:
    python manage.py send_test_email recipient@example.com
"""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.utils import timezone

from apps.accounts.email import send_transactional_email
from shared.exceptions import EmailDeliveryError


class Command(BaseCommand):
    help = 'Send a controlled diagnostic test email using the configured backend without exposing secrets.'

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            'recipient',
            help='Explicit destination email address for the diagnostic test email.',
        )
        parser.add_argument(
            '--subject',
            default='Vantix Wholesale OS — SMTP Diagnostic Test',
            help='Optional subject line for the diagnostic email.',
        )

    def handle(self, *args, **options) -> None:
        recipient = str(options['recipient'] or '').strip()
        subject = str(options['subject'] or '').strip() or 'Vantix Wholesale OS — SMTP Diagnostic Test'

        try:
            validate_email(recipient)
        except ValidationError as exc:
            raise CommandError(f'Invalid recipient email address: "{recipient}".') from exc

        backend = str(getattr(settings, 'EMAIL_BACKEND', '') or '')
        host = str(getattr(settings, 'EMAIL_HOST', '') or '')
        port = getattr(settings, 'EMAIL_PORT', None)
        use_tls = getattr(settings, 'EMAIL_USE_TLS', False)
        use_ssl = getattr(settings, 'EMAIL_USE_SSL', False)
        timeout = getattr(settings, 'EMAIL_TIMEOUT', None)
        host_user = str(getattr(settings, 'EMAIL_HOST_USER', '') or '')
        password_configured = bool(getattr(settings, 'EMAIL_HOST_PASSWORD', ''))
        from_email = str(getattr(settings, 'DEFAULT_FROM_EMAIL', '') or '')

        self.stdout.write(
            'Email Configuration: '
            f'backend={backend}, host={host or "<unset>"}, port={port}, '
            f'tls={use_tls}, ssl={use_ssl}, timeout={timeout}s, '
            f'host_user={host_user or "<unset>"}, password_configured={password_configured}, '
            f'from={from_email}'
        )

        sent_at = timezone.now().strftime('%Y-%m-%d %H:%M:%S UTC')
        text_body = (
            'This is a controlled SMTP diagnostic email from Vantix Wholesale OS.\n\n'
            f'Sent at: {sent_at}\n'
            f'Configured backend: {backend}\n'
            f'Configured sender: {from_email}\n'
        )

        try:
            send_transactional_email(
                subject=subject,
                recipient_email=recipient,
                text_body=text_body,
                context_label='smtp_diagnostic',
            )
        except EmailDeliveryError as exc:
            raise CommandError(
                f'Test email delivery failed ({exc.error_code}): {exc.detail}'
            ) from exc

        self.stdout.write(
            self.style.SUCCESS(
                f'Provider accepted diagnostic message for {recipient} via {backend}. '
                'Verify final delivery in the destination inbox.'
            )
        )
