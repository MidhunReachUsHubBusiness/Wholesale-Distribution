"""
Authentication & user lifecycle services (registration, verification, tokens, reset).
"""

from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from shared.exceptions import AppBaseException

from .email import send_password_reset_email, send_verification_email
from .models import EmailVerificationCode, PasswordResetToken, User, hash_secret_token


def revoke_all_user_refresh_tokens(user: User) -> None:
    """Blacklist all active refresh tokens for a user (password reset/change/suspension)."""
    tokens = OutstandingToken.objects.filter(user=user).exclude(
        id__in=BlacklistedToken.objects.values_list('token_id', flat=True)
    )
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=t) for t in tokens],
        ignore_conflicts=True,
    )


def issue_jwt_pair(user: User) -> tuple[str, str]:
    refresh = RefreshToken.for_user(user)
    return str(refresh.access_token), str(refresh)


@transaction.atomic
def register_user_account(data: dict, *, require_verification: bool = True) -> tuple[User, str]:
    email = data['email'].strip().lower()
    if User.objects.filter(email__iexact=email).exists():
        raise AppBaseException(
            detail='An account with this email already exists.',
            code='EMAIL_EXISTS',
            status_code=409,
        )

    user = User.objects.create_user(
        email=email,
        password=data['password'],
        first_name=data['first_name'],
        last_name=data.get('last_name', ''),
        phone=data.get('phone', ''),
        email_verified=not require_verification,
        is_active=True,
        status=User.Status.ACTIVE,
    )
    if not require_verification:
        return user, ''

    ttl_minutes = int(getattr(settings, 'EMAIL_VERIFICATION_CODE_TTL_MINUTES', 15))
    verification_record, raw_code = EmailVerificationCode.issue_for_user(user, ttl_minutes=ttl_minutes)
    send_verification_email(
        user=user,
        raw_code=raw_code,
        ttl_minutes=ttl_minutes,
        expires_at=verification_record.expires_at,
    )
    return user, raw_code


def _record_resend_rate_limit(
    *,
    cooldown_key: str,
    hourly_key: str,
    cooldown_seconds: int,
) -> None:
    if cooldown_seconds > 0:
        cache.set(cooldown_key, True, timeout=cooldown_seconds)
    if cache.add(hourly_key, 1, timeout=3600):
        return
    try:
        cache.incr(hourly_key)
    except ValueError:
        cache.set(hourly_key, 1, timeout=3600)


def resend_verification_code(*, email: str) -> None:
    """
    Re-issue and send a verification code for an unverified active user.

    Applies both per-email cooldown and rolling hourly limits (via cache + DB) and
    preserves prior codes if SMTP delivery fails. Unknown or already-verified emails
    return silently to avoid account enumeration while still respecting cooldowns.
    """
    clean_email = email.strip().lower()
    cooldown_seconds = int(getattr(settings, 'EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS', 60))
    max_per_hour = int(getattr(settings, 'EMAIL_VERIFICATION_MAX_RESENDS_PER_HOUR', 5))
    email_digest = hash_secret_token(clean_email)
    cooldown_key = f'auth:resend_verification:cd:{email_digest}'
    hourly_key = f'auth:resend_verification:hr:{email_digest}'

    if cooldown_seconds > 0 and cache.get(cooldown_key):
        raise AppBaseException(
            f'Please wait {cooldown_seconds} seconds before requesting another verification code.',
            code='VERIFICATION_RESEND_RATE_LIMITED',
            status_code=429,
        )

    cached_hourly = int(cache.get(hourly_key) or 0)
    if cached_hourly >= max_per_hour:
        raise AppBaseException(
            'Too many verification code requests. Please try again later.',
            code='VERIFICATION_RESEND_RATE_LIMITED',
            status_code=429,
        )

    with transaction.atomic():
        user = User.objects.select_for_update().filter(email__iexact=clean_email).first()
        if (
            user is None
            or user.email_verified
            or not user.is_active
            or user.status != User.Status.ACTIVE
        ):
            _record_resend_rate_limit(
                cooldown_key=cooldown_key,
                hourly_key=hourly_key,
                cooldown_seconds=cooldown_seconds,
            )
            return

        now = timezone.now()
        recent_codes = list(
            EmailVerificationCode.objects.filter(
                user=user,
                created_at__gte=now - timedelta(hours=1),
            )
            .order_by('-created_at')
            .only('id', 'created_at')
        )
        # Registration issues 1 code; allow up to `max_per_hour` resends in the rolling hour.
        if len(recent_codes) >= max_per_hour + 1:
            raise AppBaseException(
                'Too many verification code requests. Please try again later.',
                code='VERIFICATION_RESEND_RATE_LIMITED',
                status_code=429,
            )
        if (
            cooldown_seconds > 0
            and len(recent_codes) >= 2
            and (now - recent_codes[0].created_at).total_seconds() < cooldown_seconds
        ):
            raise AppBaseException(
                f'Please wait {cooldown_seconds} seconds before requesting another verification code.',
                code='VERIFICATION_RESEND_RATE_LIMITED',
                status_code=429,
            )

        ttl_minutes = int(getattr(settings, 'EMAIL_VERIFICATION_CODE_TTL_MINUTES', 15))
        verification_record, raw_code = EmailVerificationCode.issue_for_user(
            user,
            ttl_minutes=ttl_minutes,
        )
        send_verification_email(
            user=user,
            raw_code=raw_code,
            ttl_minutes=ttl_minutes,
            expires_at=verification_record.expires_at,
        )

    _record_resend_rate_limit(
        cooldown_key=cooldown_key,
        hourly_key=hourly_key,
        cooldown_seconds=cooldown_seconds,
    )


@transaction.atomic
def verify_user_email(*, email: str, code: str) -> User:
    clean_email = email.strip().lower()
    user = User.objects.filter(email__iexact=clean_email).first()
    if user is None:
        raise AppBaseException('No account found for this email.', code='USER_NOT_FOUND', status_code=404)

    active_otp = (
        EmailVerificationCode.objects.select_for_update()
        .filter(user=user, used_at__isnull=True)
        .order_by('-created_at')
        .first()
    )
    if active_otp is None or timezone.now() > active_otp.expires_at:
        raise AppBaseException(
            'Verification code has expired or is unavailable. Request a new code.',
            code='VERIFICATION_CODE_EXPIRED',
            status_code=400,
        )

    max_attempts = int(getattr(settings, 'EMAIL_VERIFICATION_MAX_ATTEMPTS', 5))
    if active_otp.attempts >= max_attempts:
        raise AppBaseException(
            'Too many verification attempts. Request a new verification code.',
            code='VERIFICATION_ATTEMPTS_EXCEEDED',
            status_code=429,
        )

    if active_otp.code_hash != hash_secret_token(code.strip()):
        active_otp.attempts += 1
        active_otp.save(update_fields=['attempts', 'updated_at'])
        raise AppBaseException('Verification code is invalid.', code='INVALID_VERIFICATION_CODE', status_code=400)

    active_otp.used_at = timezone.now()
    active_otp.save(update_fields=['used_at', 'updated_at'])
    user.email_verified = True
    user.last_login_at = timezone.now()
    user.save(update_fields=['email_verified', 'last_login_at', 'updated_at'])
    return user


def authenticate_user_credentials(*, email: str, password: str) -> User:
    clean_email = email.strip().lower()
    user = User.objects.filter(email__iexact=clean_email).first()
    if user is None or not user.check_password(password):
        raise AppBaseException('Invalid email or password.', code='INVALID_CREDENTIALS', status_code=401)

    if not user.email_verified:
        raise AppBaseException(
            'Please verify your email address before signing in.',
            code='EMAIL_NOT_VERIFIED',
            status_code=403,
        )

    if not user.is_active or user.status != User.Status.ACTIVE:
        raise AppBaseException(
            'This account is inactive or suspended.',
            code='ACCOUNT_SUSPENDED',
            status_code=403,
        )

    user.last_login = timezone.now()
    user.last_login_at = user.last_login
    user.save(update_fields=['last_login', 'last_login_at', 'updated_at'])
    return user


@transaction.atomic
def initiate_password_reset(*, email: str) -> None:
    clean_email = email.strip().lower()
    user = User.objects.filter(email__iexact=clean_email, is_active=True).first()
    if user is None:
        return
    _, raw_token = PasswordResetToken.issue_for_user(user)
    send_password_reset_email(user=user, raw_token=raw_token, ttl_minutes=30)


@transaction.atomic
def complete_password_reset(*, raw_token: str, new_password: str) -> None:
    token_obj = (
        PasswordResetToken.objects.select_for_update()
        .select_related('user')
        .filter(token_hash=hash_secret_token(raw_token.strip()), used_at__isnull=True)
        .first()
    )
    if token_obj is None or timezone.now() > token_obj.expires_at:
        raise AppBaseException(
            'This password reset link is invalid or has expired.',
            code='INVALID_RESET_TOKEN',
            status_code=400,
        )
    user = token_obj.user
    user.set_password(new_password)
    user.password_changed_at = timezone.now()
    user.save(update_fields=['password', 'password_changed_at', 'updated_at'])

    token_obj.used_at = timezone.now()
    token_obj.save(update_fields=['used_at', 'updated_at'])
    revoke_all_user_refresh_tokens(user)
