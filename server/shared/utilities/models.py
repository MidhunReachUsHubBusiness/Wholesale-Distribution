"""
Abstract reusable Django base models (zero database tables created here).
"""

import uuid

from django.db import models


class TimeStampedModel(models.Model):
    """UUID primary key + immutable audit timestamps for all enterprise records."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantOwnedAbstractModel(TimeStampedModel):
    """
    Abstract base for strictly tenant-scoped records.

    Concrete tenant foreign keys (to `tenancy.Business`) attach once the tenancy
    module is approved and migrated. PostgreSQL RLS complements this at DB level.
    """

    class Meta:
        abstract = True
