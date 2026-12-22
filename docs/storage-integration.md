# Supabase Storage & Media Integration Guide

Implementation modules: `server/shared/storage/` (`constants.py`, `metadata.py`, `service.py`) and `server/apps/core/` (`views.py`, `services.py`).

## 1. Storage Architecture

- **Buckets**:
  - `business-private` (`public=False`): Product catalog backups, supplier compliance docs, purchase/sales docs, invoices, expense receipts, bank statements, delivery proof attachments, and analytics CSV/JSON exports. Served only via short-lived Supabase signed download URLs.
  - `business-public` (`public=True`): User avatars, public brand logos, public business logos, and public product thumbnails.
- **No Local Disk Fallback**: All persistent uploads use `SupabaseStorageService` via `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Base64 `data:` URIs are explicitly rejected across tenant, user profile, product, supplier, and POD endpoints.

## 2. Security & Validation Policies

- **Tenant Path Isolation**: Every tenant object is written under `tenants/<tenant_id>/<category>/<YYYY>/<MM>/<uuid>_<sanitized_filename>`. Path traversal (`..`) or cross-tenant path access raises `StorageSecurityError` / `StoragePermissionError`.
- **MIME & Binary Inspection**: `validate_metadata_constraints` enforces per-category allowlists (`IMAGE_MIME_TYPES`, `DOCUMENT_MIME_TYPES`, `SPREADSHEET_AND_REPORT_MIME_TYPES`), extension-to-MIME matching, size caps, and Pillow image signature verification (`Image.open(...).verify()`).
- **Checksum Tracking**: Server-side uploads calculate SHA-256 digests saved in `core_stored_file.checksum_sha256` alongside `upload_status='verified'`.

## 3. Supported Frontend Upload Flows (`frontend/src/services/api/fileService.ts`)

1. **User Profile Avatar**: `AccountSettingsSection.tsx` calls `fileService.uploadAvatar(file)` -> `POST /api/v1/auth/avatar/` (stores in `business-public/avatars/`).
2. **Business Settings Logo & Onboarding Logo**: `GeneralSettingsSection.tsx` & `CreateBusinessPage.tsx` upload via `fileService.uploadTenantFile(tenantId, file, { category: 'business_docs', visibility: 'public' })`.
3. **Products, Suppliers & Delivery PODs**: `ProductFormPage.tsx` (`category='products'`), `SupplierFormPage.tsx` (`category='suppliers'`), and `DeliveriesPage.tsx` (`category='deliveries'`, linking `attachmentFileId` on `DeliveryTask.proof_attachment_file`).
4. **Custom Analytics Exports**: `apps.analytics.services.export_report_to_storage` persists generated CSV/JSON files directly to `business-private` (`category='reports'`) and attaches a signed download URL to `CustomReportExport`.
