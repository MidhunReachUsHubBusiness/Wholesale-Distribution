import type { User } from '@/types/auth';
import { API_ENDPOINTS } from './endpoints';
import { apiGet, apiUpload } from './httpClient';

export type StorageFileCategory =
  | 'products'
  | 'brands'
  | 'employees'
  | 'customers'
  | 'suppliers'
  | 'purchases'
  | 'sales'
  | 'invoices'
  | 'returns'
  | 'expenses'
  | 'deliveries'
  | 'bank_statements'
  | 'reports'
  | 'business_docs';

export interface StoredFileRecord {
  id: string;
  tenantId: string;
  originalFilename: string;
  storedFilename: string;
  storageBucket: string;
  storagePath: string;
  contentType: string;
  fileSize: number;
  category: StorageFileCategory;
  visibility: 'private' | 'public';
  uploadStatus: 'pending_upload' | 'verified' | 'failed' | 'deleted';
  associatedModel?: string;
  associatedObjectId?: string;
  url?: string | null;
  createdAt: string;
}

export const fileService = {
  async uploadAvatar(file: File): Promise<User> {
    const formData = new FormData();
    formData.append('file', file);
    return apiUpload<User>(API_ENDPOINTS.auth.avatar, formData);
  },

  async uploadTenantFile(
    tenantId: string,
    file: File,
    options: {
      category: StorageFileCategory;
      visibility?: 'private' | 'public';
      associatedModel?: string;
      associatedObjectId?: string;
    },
  ): Promise<StoredFileRecord> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', options.category);
    if (options.visibility) formData.append('visibility', options.visibility);
    if (options.associatedModel) formData.append('associatedModel', options.associatedModel);
    if (options.associatedObjectId) formData.append('associatedObjectId', options.associatedObjectId);
    return apiUpload<StoredFileRecord>(API_ENDPOINTS.files.upload(tenantId), formData);
  },

  async getDownloadUrl(tenantId: string, fileId: string): Promise<{ url: string }> {
    return apiGet<{ url: string }>(API_ENDPOINTS.files.downloadUrl(tenantId, fileId));
  },
};
