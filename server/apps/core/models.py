"""
Concrete `StoredFile` metadata model in `apps.core` backed by Supabase Storage.
Zero binary content is stored inside PostgreSQL.
"""

from django.conf import settings
from django.db import models

from shared.storage.metadata import AbstractStoredFileMetadata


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
