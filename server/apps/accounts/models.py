"""
Custom User model (`accounts.User`), Email Verification, and Password Reset tokens.

Must be configured in `settings.AUTH_USER_MODEL = 'accounts.User'` BEFORE generating
initial migrations for the project.
"""

import hashlib
import secrets
from typing import Any

from django.conf import settings
from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.utils import timezone

from shared.utilities.models import TimeStampedModel


def hash_secret_token(raw_value: str) -> str:
    return hashlib.sha256(raw_value.encode('utf-8')).hexdigest()


class UserManager(BaseUserManager['User']):
    """Email-first user manager for wholesale platform & business users."""

    use_in_migrations = True

    def _create_user(
        self,
        email: str,
        password: str | None,
        **extra_fields: Any,
    ) -> 'User':
        if not email or not str(email).strip():
            raise ValueError('A valid email address is required.')

        normalized_email = self.normalize_email(str(email).strip().lower())
        user = self.model(email=normalized_email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_user(
        self,
        email: str,
        password: str | None = None,
        **extra_fields: Any,
    ) -> 'User':
        extra_fields.setdefault('is_staff', False)
        extra_fields.setdefault('is_superuser', False)
        extra_fields.setdefault('is_platform_admin', False)
        extra_fields.setdefault('is_active', True)
        extra_fields.setdefault('status', User.Status.ACTIVE)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(
        self,
        email: str,
        password: str | None,
        **extra_fields: Any,
    ) -> 'User':
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_platform_admin', True)
        extra_fields.setdefault('is_active', True)
        extra_fields.setdefault('email_verified', True)
        extra_fields.setdefault('status', User.Status.ACTIVE)

        if extra_fields.get('is_staff') is not True:
            raise ValueError('Superuser must have is_staff=True.')
        if extra_fields.get('is_superuser') is not True:
            raise ValueError('Superuser must have is_superuser=True.')

        return self._create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin, TimeStampedModel):
    """
    Platform-level user identity.

    A single User can belong to zero, one, or multiple wholesale Business tenants via
    `tenancy.BusinessMembership`. Platform-wide SaaS operators carry `is_platform_admin=True`.
    """

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'
        SUSPENDED = 'suspended', 'Suspended'

    email = models.EmailField(max_length=255, unique=True, db_index=True)
    first_name = models.CharField(max_length=150)
    last_name = models.CharField(max_length=150, blank=True, default='')
    phone = models.CharField(max_length=32, blank=True, default='')

    # Metadata reference to `core.StoredFile` (stored in Supabase Storage) without
    # creating a circular initial migration dependency between `accounts` and `core`.
    avatar_file_id = models.UUIDField(null=True, blank=True)
    avatar_url = models.CharField(max_length=1000, blank=True, default='')

    email_verified = models.BooleanField(default=False, db_index=True)
    is_platform_admin = models.BooleanField(default=False, db_index=True)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    last_login_at = models.DateTimeField(null=True, blank=True)
    password_changed_at = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['first_name']

    class Meta:
        db_table = 'accounts_user'
        ordering = ('-created_at',)

    @property
    def full_name(self) -> str:
        return f'{self.first_name} {self.last_name}'.strip()

    @full_name.setter
    def full_name(self, value: str) -> None:
        parts = str(value or '').strip().split(None, 1)
        self.first_name = parts[0] if parts else ''
        self.last_name = parts[1] if len(parts) > 1 else ''

    def __str__(self) -> str:
        return f'{self.full_name} <{self.email}>'.strip()


class EmailVerificationCode(TimeStampedModel):
    """Hashed short-lived OTP verification code for registration activation."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='verification_codes',
    )
    code_hash = models.CharField(max_length=64, db_index=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)

    class Meta:
        db_table = 'accounts_email_verification_code'
        ordering = ('-created_at',)

    @classmethod
    def issue_for_user(cls, user: User, ttl_minutes: int = 15) -> tuple['EmailVerificationCode', str]:
        raw_code = f'{secrets.randbelow(900000) + 100000}'
        cls.objects.filter(user=user, used_at__isnull=True).update(used_at=timezone.now())
        record = cls.objects.create(
            user=user,
            code_hash=hash_secret_token(raw_code),
            expires_at=timezone.now() + timezone.timedelta(minutes=ttl_minutes),
        )
        return record, raw_code


class PasswordResetToken(TimeStampedModel):
    """Hashed single-use password reset token."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='password_reset_tokens',
    )
    token_hash = models.CharField(max_length=64, unique=True, db_index=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'accounts_password_reset_token'
        ordering = ('-created_at',)

    @classmethod
    def issue_for_user(cls, user: User, ttl_minutes: int = 30) -> tuple['PasswordResetToken', str]:
        raw_token = secrets.token_urlsafe(32)
        cls.objects.filter(user=user, used_at__isnull=True).update(used_at=timezone.now())
        record = cls.objects.create(
            user=user,
            token_hash=hash_secret_token(raw_token),
            expires_at=timezone.now() + timezone.timedelta(minutes=ttl_minutes),
        )
        return record, raw_token
