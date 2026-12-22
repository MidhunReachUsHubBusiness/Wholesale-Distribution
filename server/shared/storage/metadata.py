"""
Reusable file metadata structures (zero binary bytes stored in PostgreSQL).

`AbstractStoredFileMetadata` defines all column contracts ready to become a concrete
`StoredFile` table once `tenancy.Business` and `AUTH_USER_MODEL` are registered
and migrated.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional
import uuid

from django.db import models

from shared.utilities.models import TenantOwnedAbstractModel


@dataclass(frozen=True)
class StoredFileMetadataRecord:
    """In-memory / API representation of persisted Supabase file metadata."""

    tenant_id: str
    original_filename: str
    stored_filename: str
    storage_bucket: str
    storage_path: str
    content_type: str
    file_size: int
    category: str
    visibility: str = 'private'
    upload_status: str = 'verified'
    uploaded_by_id: Optional[str] = None
    associated_model: str = ''
    associated_object_id: str = ''
    checksum_sha256: str = ''
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    uploaded_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class AbstractStoredFileMetadata(TenantOwnedAbstractModel):
    """
    Abstract PostgreSQL metadata schema blueprint for Supabase Storage objects.

    Concrete subclasses bind `tenant` FK to `tenancy.Business` and `uploaded_by`
    FK to `settings.AUTH_USER_MODEL` before creating the initial migration.
    """

    class Visibility(models.TextChoices):
        PRIVATE = 'private', 'Private'
        PUBLIC = 'public', 'Public'

    class UploadStatus(models.TextChoices):
        PENDING_UPLOAD = 'pending_upload', 'Pending Upload Verification'
        VERIFIED = 'verified', 'Verified'
        FAILED = 'failed', 'Failed'
        DELETED = 'deleted', 'Deleted'

    original_filename = models.CharField(max_length=255)
    stored_filename = models.CharField(max_length=255)
    storage_bucket = models.CharField(max_length=100, db_index=True)
    storage_path = models.CharField(max_length=512)
    content_type = models.CharField(max_length=128)
    file_size = models.BigIntegerField()
    checksum_sha256 = models.CharField(max_length=64, blank=True, default='')
    category = models.CharField(max_length=64, db_index=True)
    visibility = models.CharField(
        max_length=16,
        choices=Visibility.choices,
        default=Visibility.PRIVATE,
    )
    upload_status = models.CharField(
        max_length=24,
        choices=UploadStatus.choices,
        default=UploadStatus.PENDING_UPLOAD,
        db_index=True,
    )
    associated_model = models.CharField(max_length=100, blank=True, default='', db_index=True)
    associated_object_id = models.CharField(max_length=64, blank=True, default='', db_index=True)

    class Meta:
        abstract = True
        ordering = ('-created_at',)
