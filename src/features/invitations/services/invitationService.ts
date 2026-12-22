import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPost } from '@/services/api/httpClient';
import type {
  CreateInvitationPayload,
  Invitation,
  InvitationLookupResult,
} from '@/types/invitation';
import type { UserBusinessMembership } from '@/types/tenant';

export const invitationService = {
  async lookupByCode(code: string): Promise<InvitationLookupResult> {
    return apiGet<InvitationLookupResult>(API_ENDPOINTS.invitations.lookup(code));
  },

  async acceptByCode(
    code: string,
  ): Promise<{ invitation: Invitation; membership?: UserBusinessMembership }> {
    return apiPost<{ invitation: Invitation; membership?: UserBusinessMembership }>(
      API_ENDPOINTS.invitations.accept(code),
    );
  },

  async rejectByCode(code: string): Promise<{ invitation: Invitation }> {
    return apiPost<{ invitation: Invitation }>(API_ENDPOINTS.invitations.reject(code));
  },

  async listForTenant(tenantId: string): Promise<Invitation[]> {
    return apiGet<Invitation[]>(API_ENDPOINTS.invitations.tenantList(tenantId));
  },

  async createForTenant(
    tenantId: string,
    payload: CreateInvitationPayload,
  ): Promise<Invitation> {
    return apiPost<Invitation, CreateInvitationPayload>(
      API_ENDPOINTS.invitations.tenantCreate(tenantId),
      payload,
    );
  },

  async revoke(tenantId: string, invitationId: string): Promise<Invitation> {
    return apiPost<Invitation>(API_ENDPOINTS.invitations.tenantRevoke(tenantId, invitationId));
  },

  async resend(tenantId: string, invitationId: string): Promise<Invitation> {
    return apiPost<Invitation>(API_ENDPOINTS.invitations.tenantResend(tenantId, invitationId));
  },
};
