import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch } from '@/services/api/httpClient';
import type {
  BusinessSettings,
  UpdateAddressSettingsPayload,
  UpdateGeneralSettingsPayload,
  UpdateNotificationSettingsPayload,
  UpdateRegionalSettingsPayload,
  UpdateTaxSettingsPayload,
} from '@/types/settings';

export const businessSettingsService = {
  async get(tenantId: string): Promise<BusinessSettings> {
    return apiGet<BusinessSettings>(API_ENDPOINTS.settings.get(tenantId));
  },

  async updateGeneral(
    tenantId: string,
    payload: UpdateGeneralSettingsPayload,
  ): Promise<BusinessSettings> {
    return apiPatch<BusinessSettings, UpdateGeneralSettingsPayload>(
      API_ENDPOINTS.settings.updateGeneral(tenantId),
      payload,
    );
  },

  async updateAddress(
    tenantId: string,
    payload: UpdateAddressSettingsPayload,
  ): Promise<BusinessSettings> {
    return apiPatch<BusinessSettings, UpdateAddressSettingsPayload>(
      API_ENDPOINTS.settings.updateAddress(tenantId),
      payload,
    );
  },

  async updateTax(
    tenantId: string,
    payload: UpdateTaxSettingsPayload,
  ): Promise<BusinessSettings> {
    return apiPatch<BusinessSettings, UpdateTaxSettingsPayload>(
      API_ENDPOINTS.settings.updateTax(tenantId),
      payload,
    );
  },

  async updateRegional(
    tenantId: string,
    payload: UpdateRegionalSettingsPayload,
  ): Promise<BusinessSettings> {
    return apiPatch<BusinessSettings, UpdateRegionalSettingsPayload>(
      API_ENDPOINTS.settings.updateRegional(tenantId),
      payload,
    );
  },

  async updateNotifications(
    tenantId: string,
    payload: UpdateNotificationSettingsPayload,
  ): Promise<BusinessSettings> {
    return apiPatch<BusinessSettings, UpdateNotificationSettingsPayload>(
      API_ENDPOINTS.settings.updateNotifications(tenantId),
      payload,
    );
  },
};
