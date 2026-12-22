import type {
  CommunicationChannelProviderConfig,
  CommunicationLog,
  CustomerFollowUpTask,
  RecipientChannelConsent,
  SendCommunicationPayload,
  UpdateConsentPayload,
  UpdateProviderConfigPayload,
} from '@/features/communications/types/communications';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch, apiPost } from '@/services/api/httpClient';

export const communicationsService = {
  async getHistory(
    tenantId: string,
    params?: { channel?: string; recipientType?: string; status?: string; search?: string },
  ): Promise<CommunicationLog[]> {
    return apiGet<CommunicationLog[]>(API_ENDPOINTS.communications.history(tenantId), { params });
  },

  async sendMessage(
    tenantId: string,
    payload: SendCommunicationPayload,
  ): Promise<CommunicationLog> {
    return apiPost<CommunicationLog, SendCommunicationPayload>(
      API_ENDPOINTS.communications.send(tenantId),
      payload,
    );
  },

  async getProviders(tenantId: string): Promise<CommunicationChannelProviderConfig[]> {
    return apiGet<CommunicationChannelProviderConfig[]>(
      API_ENDPOINTS.communications.providers(tenantId),
    );
  },

  async updateProvider(
    tenantId: string,
    channel: string,
    payload: UpdateProviderConfigPayload,
  ): Promise<CommunicationChannelProviderConfig> {
    return apiPatch<CommunicationChannelProviderConfig, UpdateProviderConfigPayload>(
      API_ENDPOINTS.communications.providerDetail(tenantId, channel),
      payload,
    );
  },

  async getConsents(tenantId: string): Promise<RecipientChannelConsent[]> {
    return apiGet<RecipientChannelConsent[]>(API_ENDPOINTS.communications.consents(tenantId));
  },

  async updateConsent(
    tenantId: string,
    payload: UpdateConsentPayload,
  ): Promise<RecipientChannelConsent> {
    return apiPatch<RecipientChannelConsent, UpdateConsentPayload>(
      API_ENDPOINTS.communications.consents(tenantId),
      payload,
    );
  },

  async getFollowUpTasks(tenantId: string): Promise<CustomerFollowUpTask[]> {
    return apiGet<CustomerFollowUpTask[]>(API_ENDPOINTS.communications.followUpTasks(tenantId));
  },

  async followUpAction(
    tenantId: string,
    taskId: string,
    action: 'complete' | 'dismiss',
  ): Promise<CustomerFollowUpTask> {
    return apiPost<CustomerFollowUpTask>(
      API_ENDPOINTS.communications.followUpAction(tenantId, taskId, action),
      {},
    );
  },
};
