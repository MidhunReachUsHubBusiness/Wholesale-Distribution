"""
Transactional authentication email delivery with strict SMTP error handling and safe logging.

Security guarantees:
- Verification OTP codes, password reset tokens, and SMTP credentials are NEVER logged.
- Delivery failures raise `EmailDeliveryError` instead of being silently swallowed.
"""

from datetime import datetime
from datetime import timezone as dt_timezone
import logging
import smtplib
import socket

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.utils.html import escape

from shared.exceptions import EmailDeliveryError

logger = logging.getLogger('apps.accounts.email')

_SMTP_BACKEND_PATH = 'django.core.mail.backends.smtp.EmailBackend'
_CONSOLE_BACKEND_PATH = 'django.core.mail.backends.console.EmailBackend'


def is_dev_email_fallback_active() -> bool:
    """
    Return True only in local debug mode when email is not wired to a real delivery provider
    (console backend or SMTP backend without EMAIL_HOST configured).
    """
    if not getattr(settings, 'DEBUG', False):
        return False
    backend_path = str(getattr(settings, 'EMAIL_BACKEND', '') or '').strip()
    if backend_path == _CONSOLE_BACKEND_PATH:
        return True
    if backend_path == _SMTP_BACKEND_PATH:
        return not bool(str(getattr(settings, 'EMAIL_HOST', '') or '').strip())
    return False


def _assert_smtp_configured() -> None:
    backend_path = str(getattr(settings, 'EMAIL_BACKEND', '') or '')
    if backend_path != _SMTP_BACKEND_PATH:
        return

    email_host = str(getattr(settings, 'EMAIL_HOST', '') or '').strip()
    from_email = str(getattr(settings, 'DEFAULT_FROM_EMAIL', '') or '').strip()
    if not email_host:
        raise EmailDeliveryError(
            'Unable to send email right now. Email service is not configured or temporarily unavailable.'
        )
    if not from_email:
        raise EmailDeliveryError(
            'Unable to send email right now. Sender address is not configured.'
        )


def send_transactional_email(
    *,
    subject: str,
    recipient_email: str,
    text_body: str,
    html_body: str | None = None,
    context_label: str = 'transactional_email',
    user_id: object = None,
) -> None:
    """
    Send a single transactional email using Django's configured backend.

    Raises `EmailDeliveryError` on configuration, SMTP auth, connection, or timeout errors.
    """
    backend_path = str(getattr(settings, 'EMAIL_BACKEND', '') or '')
    try:
        _assert_smtp_configured()
    except EmailDeliveryError:
        logger.error(
            'Email delivery aborted (%s): SMTP configuration missing. user_id=%s recipient=%s',
            context_label,
            user_id,
            recipient_email,
        )
        raise

    message = EmailMultiAlternatives(
        subject=subject,
        body=text_body,
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[recipient_email],
    )
    if html_body:
        message.attach_alternative(html_body, 'text/html')

    try:
        sent_count = message.send(fail_silently=False)
    except smtplib.SMTPAuthenticationError as exc:
        logger.error(
            'Email delivery failed (%s): SMTP authentication error (code=%s) user_id=%s recipient=%s',
            context_label,
            exc.smtp_code,
            user_id,
            recipient_email,
        )
        raise EmailDeliveryError() from exc
    except (TimeoutError, socket.timeout) as exc:
        logger.error(
            'Email delivery failed (%s): SMTP timeout (%ss) user_id=%s recipient=%s',
            context_label,
            getattr(settings, 'EMAIL_TIMEOUT', None),
            user_id,
            recipient_email,
        )
        raise EmailDeliveryError() from exc
    except (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, OSError) as exc:
        logger.error(
            'Email delivery failed (%s): SMTP connection error (%s) user_id=%s recipient=%s',
            context_label,
            type(exc).__name__,
            user_id,
            recipient_email,
        )
        raise EmailDeliveryError() from exc
    except smtplib.SMTPException as exc:
        logger.error(
            'Email delivery failed (%s): SMTP error (%s) user_id=%s recipient=%s',
            context_label,
            type(exc).__name__,
            user_id,
            recipient_email,
        )
        raise EmailDeliveryError() from exc
    except Exception as exc:
        logger.error(
            'Email delivery failed (%s): unexpected backend error (%s) user_id=%s recipient=%s',
            context_label,
            type(exc).__name__,
            user_id,
            recipient_email,
        )
        raise EmailDeliveryError() from exc

    if sent_count < 1:
        logger.error(
            'Email delivery failed (%s): backend sent 0 messages user_id=%s recipient=%s backend=%s',
            context_label,
            user_id,
            recipient_email,
            backend_path,
        )
        raise EmailDeliveryError()

    logger.info(
        'Email delivered (%s): user_id=%s recipient=%s backend=%s',
        context_label,
        user_id,
        recipient_email,
        backend_path,
    )


def send_verification_email(
    *,
    user,
    raw_code: str,
    ttl_minutes: int,
    expires_at: datetime | None = None,
) -> None:
    """Deliver a 6-digit account verification code with expiration details."""
    greeting_name = str(getattr(user, 'first_name', '') or '').strip() or 'there'
    expiry_note = f'This verification code expires in {ttl_minutes} minutes.'
    if expires_at is not None:
        utc_expiry = expires_at.astimezone(dt_timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
        expiry_note = (
            f'This verification code expires in {ttl_minutes} minutes (at {utc_expiry}).'
        )

    text_body = (
        f'Hi {greeting_name},\n\n'
        'Use the following 6-digit verification code to verify your Vantix Wholesale OS account:\n\n'
        f'{raw_code}\n\n'
        f'{expiry_note}\n\n'
        'If you did not create a Vantix Wholesale OS account, you can safely ignore this email.\n'
    )

    safe_name = escape(greeting_name)
    safe_code = escape(raw_code)
    safe_expiry = escape(expiry_note)
    html_body = (
        '<div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 520px;">'
        '<h2 style="margin-bottom: 12px;">Verify your email address</h2>'
        f'<p>Hi {safe_name},</p>'
        '<p>Use the following 6-digit verification code to activate your Vantix Wholesale OS account:</p>'
        '<div style="margin: 20px 0; padding: 14px 18px; background: #f8fafc; '
        'border: 1px solid #e2e8f0; border-radius: 8px; font-size: 24px; '
        f'font-weight: 700; letter-spacing: 6px; text-align: center;">{safe_code}</div>'
        f'<p style="color: #475569; font-size: 14px;">{safe_expiry}</p>'
        '<p style="color: #64748b; font-size: 12px;">'
        'If you did not create a Vantix Wholesale OS account, you can safely ignore this email.'
        '</p>'
        '</div>'
    )

    send_transactional_email(
        subject='Verify your Vantix Wholesale OS account',
        recipient_email=user.email,
        text_body=text_body,
        html_body=html_body,
        context_label='email_verification',
        user_id=user.id,
    )


def send_password_reset_email(*, user, raw_token: str, ttl_minutes: int = 30) -> None:
    """Deliver a password reset token with expiration notice."""
    greeting_name = str(getattr(user, 'first_name', '') or '').strip() or 'there'
    text_body = (
        f'Hi {greeting_name},\n\n'
        f'Use this password reset token: {raw_token}\n\n'
        f'This token expires in {ttl_minutes} minutes.\n\n'
        'If you did not request a password reset, you can safely ignore this email.\n'
    )
    send_transactional_email(
        subject='Reset your Vantix Wholesale OS password',
        recipient_email=user.email,
        text_body=text_body,
        context_label='password_reset',
        user_id=user.id,
    )
