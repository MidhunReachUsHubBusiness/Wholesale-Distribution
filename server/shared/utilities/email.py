"""
SMTP & transactional email configuration helpers.

Reads SMTP settings strictly from environment variables and formats sender
display names consistently without hardcoding credentials.
"""

from email.utils import formataddr, parseaddr
from typing import Any

from django.core.exceptions import ImproperlyConfigured

NON_DELIVERY_EMAIL_BACKENDS = {
    'django.core.mail.backends.console.EmailBackend',
    'django.core.mail.backends.dummy.EmailBackend',
    'django.core.mail.backends.locmem.EmailBackend',
    'django.core.mail.backends.filebased.EmailBackend',
}


def format_sender_address(raw_email: str, display_name: str = '') -> str:
    """Format sender email with optional display name using RFC 5322 rules."""
    cleaned_raw = str(raw_email or '').strip()
    parsed_name, parsed_addr = parseaddr(cleaned_raw)
    cleaned_display = str(display_name or '').strip()

    if parsed_name and parsed_addr:
        return formataddr((parsed_name, parsed_addr))
    if cleaned_display and parsed_addr:
        return formataddr((cleaned_display, parsed_addr))
    return parsed_addr or cleaned_raw


def build_email_settings(env_config: Any, *, production: bool = False) -> dict[str, Any]:
    """
    Build Django email & SMTP settings from environment variables.

    In production, non-transactional backends (console/locmem/dummy/filebased)
    are disallowed and `EMAIL_HOST` + `DEFAULT_FROM_EMAIL` are mandatory.
    """
    raw_backend = str(
        env_config('DJANGO_EMAIL_BACKEND', default='') or env_config('EMAIL_BACKEND', default='') or ''
    ).strip()
    email_backend = raw_backend or 'django.core.mail.backends.smtp.EmailBackend'
    email_host = str(env_config('EMAIL_HOST', default='') or '').strip()
    email_port = int(env_config('EMAIL_PORT', default=587, cast=int))
    email_host_user = str(env_config('EMAIL_HOST_USER', default='') or '').strip()
    email_host_password = str(env_config('EMAIL_HOST_PASSWORD', default='') or '')
    email_use_tls = bool(env_config('EMAIL_USE_TLS', default=True, cast=bool))
    email_use_ssl = bool(env_config('EMAIL_USE_SSL', default=False, cast=bool))
    default_timeout = 15 if production else 10
    email_timeout = max(1, int(env_config('EMAIL_TIMEOUT', default=default_timeout, cast=int)))

    from_name = str(env_config('DEFAULT_FROM_NAME', default='Vantix Wholesale OS') or '').strip()
    raw_from_email = str(env_config('DEFAULT_FROM_EMAIL', default='') or '').strip()

    if email_use_tls and email_use_ssl:
        raise ImproperlyConfigured(
            'Conflicting SMTP transport flags: EMAIL_USE_TLS and EMAIL_USE_SSL cannot both be True.'
        )

    if production:
        if email_backend in NON_DELIVERY_EMAIL_BACKENDS:
            raise ImproperlyConfigured(
                f'DJANGO_EMAIL_BACKEND "{email_backend}" cannot be used in production.'
            )
        if email_backend == 'django.core.mail.backends.smtp.EmailBackend':
            if not email_host:
                raise ImproperlyConfigured('EMAIL_HOST must be configured in production.')
            if not raw_from_email:
                raise ImproperlyConfigured('DEFAULT_FROM_EMAIL must be configured in production.')

    effective_from_address = raw_from_email or (
        email_host_user if '@' in email_host_user else 'noreply@example.com'
    )
    formatted_from = format_sender_address(effective_from_address, from_name)

    return {
        'EMAIL_BACKEND': email_backend,
        'EMAIL_HOST': email_host,
        'EMAIL_PORT': email_port,
        'EMAIL_HOST_USER': email_host_user,
        'EMAIL_HOST_PASSWORD': email_host_password,
        'EMAIL_USE_TLS': email_use_tls,
        'EMAIL_USE_SSL': email_use_ssl,
        'EMAIL_TIMEOUT': email_timeout,
        'DEFAULT_FROM_NAME': from_name,
        'DEFAULT_FROM_EMAIL': formatted_from,
        'SERVER_EMAIL': formatted_from,
    }
