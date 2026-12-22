export type InvitationStatus = 'pending' | 'accepted' | 'rejected' | 'expired' | 'revoked';

export type InvitationDeliveryStatus =
  | 'pending'
  | 'sent'
  | 'dev_fallback'
  | 'failed'
  | 'simulated';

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
  deliveryStatus?: InvitationDeliveryStatus;
  deliveryError?: string;
  lastSentAt?: string | null;
  deliveryAttempts?: number;
  deliveryMessage?: string | null;
  joinLink?: string | null;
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
