export type InvitationStatus = 'pending' | 'accepted' | 'rejected' | 'expired' | 'revoked';

export interface Invitation {
  id: string;
  tenantId: string;
  tenantName: string;
  tenantCategory: string;
  inviteeName: string;
  inviteeEmail: string;
  inviteePhone: string;
  department: string;
  roleId: string;
  roleName: string;
  invitedByName: string;
  invitedByEmail: string;
  message?: string;
  inviteCode: string;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
}

export interface CreateInvitationPayload {
  inviteeName: string;
  inviteeEmail: string;
  inviteePhone: string;
  department: string;
  roleId: string;
  message?: string;
}

export interface InvitationLookupResult {
  invitation: Invitation;
  canAccept: boolean;
  reason?: string;
}
