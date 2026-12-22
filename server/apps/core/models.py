"""
Concrete `StoredFile`, `PlatformSetting`, `DocumentSequence`, and `IdempotencyRecord` models in `apps.core`.
Zero binary content is stored inside PostgreSQL; files live in Supabase Storage.
"""

from django.conf import settings
from django.db import models

from shared.storage.metadata import AbstractStoredFileMetadata
from shared.utilities.models import TimeStampedModel


class StoredFile(AbstractStoredFileMetadata):
    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='stored_files',
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='uploaded_files',
    )

    class Meta:
        db_table = 'core_stored_file'
        ordering = ('-created_at',)
        constraints = [
            models.UniqueConstraint(
                fields=['storage_bucket', 'storage_path'],
                name='uq_core_stored_file_bucket_path',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'category'], name='idx_core_file_tenant_cat'),
        ]

    def __str__(self) -> str:
        return f'{self.tenant_id}: {self.storage_bucket}/{self.storage_path}'


class PlatformSetting(TimeStampedModel):
    """Global SaaS platform configuration managed exclusively by Platform Super Admins."""

    key = models.CharField(max_length=32, unique=True, default='global')
    platform_name = models.CharField(max_length=120, default='Vantix Wholesale OS')
    support_email = models.EmailField(max_length=255, default='support@vantix.io')
    default_trial_days = models.PositiveIntegerField(default=14)
    allow_self_registration = models.BooleanField(default=True)
    require_email_verification = models.BooleanField(default=True)
    maintenance_mode = models.BooleanField(default=False)
    session_timeout_minutes = models.PositiveIntegerField(default=60)

    class Meta:
        db_table = 'core_platform_setting'

    def __str__(self) -> str:
        return f'{self.platform_name} ({self.key})'


class DocumentSequence(TimeStampedModel):
    """Transactional per-tenant document numbering sequence (PO, SO, GRN, INV, JE, etc.)."""

    tenant = models.ForeignKey(
        'tenancy.Tenant',
        on_delete=models.CASCADE,
        related_name='document_sequences',
    )
    prefix = models.CharField(max_length=24)
    fiscal_year = models.CharField(max_length=8)
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'core_document_sequence'
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'prefix', 'fiscal_year'],
                name='uq_core_doc_seq_tenant_prefix_year',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.tenant_id}:{self.prefix}-{self.fiscal_year}#{self.last_number}'


class IdempotencyRecord(TimeStampedModel):
    """Database-backed idempotency ledger preventing duplicate posting or retries."""

    tenant_id = models.UUIDField(db_index=True)
    endpoint = models.CharField(max_length=160)
    key = models.CharField(max_length=128)
    response_status = models.PositiveSmallIntegerField(default=200)
    response_body = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = 'core_idempotency_record'
        constraints = [
            models.UniqueConstraint(
                fields=['tenant_id', 'endpoint', 'key'],
                name='uq_core_idempotency_tenant_ep_key',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.tenant_id}:{self.endpoint}:{self.key}'
