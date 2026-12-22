"""
Abstract foundation models only (no concrete tables or migrations created here).
"""

import uuid

from django.db import models


class TimeStampedModel(models.Model):
    """Base abstract model using UUID primary keys and UTC audit timestamps."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantOwnedAbstractModel(TimeStampedModel):
    """
    Abstract foundation template for tenant-scoped business records.

    Concrete tenant foreign keys will attach cleanly once the Business (Tenant)
    model in `apps.tenants` is implemented and reviewed.
    """

    class Meta:
        abstract = True
