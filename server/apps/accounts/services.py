"""
Authentication & user lifecycle services (registration, verification, tokens, reset).
"""

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from shared.exceptions import AppBaseException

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
def register_user_account(data: dict) -> tuple[User, str]:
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
        email_verified=False,
        is_active=True,
        status=User.Status.ACTIVE,
    )
    _, raw_code = EmailVerificationCode.issue_for_user(user)

    send_mail(
        subject='Verify your Vantix Wholesale OS account',
        message=f'Your email verification code is: {raw_code}',
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=True,
    )
    return user, raw_code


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

    if active_otp.attempts >= 5:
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
    send_mail(
        subject='Reset your Vantix Wholesale OS password',
        message=f'Use this password reset token: {raw_token}',
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=True,
    )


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
