import * as React from 'react';
import { Ban, Copy, Mail, MoreHorizontal, RefreshCw, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { env } from '@/config/env';
import { InviteEmployeeModal } from '@/features/invitations/components/InviteEmployeeModal';
import {
  createInvitationThunk,
  fetchInvitations,
  resendInvitationThunk,
  revokeInvitationThunk,
} from '@/features/invitations/slice/invitationSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { fetchRoles } from '@/features/roles/slice/roleSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type {
  CreateInvitationPayload,
  Invitation,
  InvitationDeliveryStatus,
  InvitationStatus,
} from '@/types/invitation';
import { formatDate } from '@/utils/format';

const statusBadgeMap: Record<InvitationStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Pending', variant: 'warning' },
  accepted: { label: 'Accepted', variant: 'success' },
  rejected: { label: 'Declined', variant: 'danger' },
  expired: { label: 'Expired', variant: 'neutral' },
  revoked: { label: 'Revoked', variant: 'danger' },
};

const deliveryBadgeMap: Record<
  InvitationDeliveryStatus,
  { label: string; variant: BadgeVariant }
> = {
  sent: { label: 'Email Sent', variant: 'success' },
  dev_fallback: { label: 'Dev Link Only', variant: 'warning' },
  failed: { label: 'Delivery Failed', variant: 'danger' },
  simulated: { label: 'Simulated', variant: 'info' },
  pending: { label: 'Pending', variant: 'neutral' },
};

function notifyDeliveryOutcome(inv: Invitation, action: 'create' | 'resend'): void {
  const delivery = inv.deliveryStatus ?? (env.apiMode === 'mock' ? 'simulated' : 'pending');
  if (delivery === 'sent') {
    toast.success(
      inv.deliveryMessage ??
        (action === 'create'
          ? `Invitation email sent to ${inv.inviteeEmail}`
          : `Invitation expiry extended and emailed to ${inv.inviteeEmail}`),
    );
    return;
  }
  if (delivery === 'dev_fallback') {
    toast.warning(
      inv.deliveryMessage ??
        'SMTP is not configured in development; email was not sent. Use Copy Invite Link to test onboarding.',
    );
    return;
  }
  if (delivery === 'failed') {
    toast.error(
      inv.deliveryMessage ??
        (action === 'create'
          ? 'Invitation created, but email delivery failed. Check SMTP settings and retry.'
          : 'Could not deliver invitation email. Check SMTP settings and try again.'),
    );
    return;
  }
  if (delivery === 'simulated') {
    toast.success(
      action === 'create'
        ? `Simulated invitation created (${inv.inviteCode})`
        : 'Simulated invitation expiry extended and re-dispatched',
    );
    return;
  }
  toast.info(
    action === 'create' ? `Invitation saved (${inv.inviteCode})` : 'Invitation updated',
  );
}

export const InvitationsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();

  const { items, loading } = useAppSelector((s) => s.invitations);
  const roles = useAppSelector((s) => s.roles.items);

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | InvitationStatus>('all');
  const [inviteModalOpen, setInviteModalOpen] = React.useState(false);
  const [revokingInv, setRevokingInv] = React.useState<Invitation | null>(null);
  const [revoking, setRevoking] = React.useState(false);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchInvitations(activeTenantId));
    if (can('roles.view')) {
      void dispatch(fetchRoles(activeTenantId));
    }
  }, [activeTenantId, can, dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.inviteeName.toLowerCase().includes(q) ||
        inv.inviteeEmail.toLowerCase().includes(q) ||
        inv.inviteCode.toLowerCase().includes(q) ||
        inv.roleName.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const bannerConfig = React.useMemo(() => {
    if (env.apiMode === 'mock') {
      return {
        variant: 'info' as const,
        message:
          'Simulated mode active: Invitation emails are simulated locally. Copy the simulated invite link or switch to the target mock account to test onboarding.',
      };
    }

    const hasDevFallbackLink = items.some(
      (inv) => inv.status === 'pending' && inv.deliveryStatus === 'dev_fallback' && Boolean(inv.joinLink),
    );
    if (hasDevFallbackLink) {
      return {
        variant: 'warning' as const,
        message:
          'Development fallback mode: Backend SMTP is not configured, so invitation emails were not sent. Copy the one-time dev invite link below to test onboarding.',
      };
    }

    const hasFailedDelivery = items.some(
      (inv) =>
        (inv.status === 'pending' || inv.status === 'expired') && inv.deliveryStatus === 'failed',
    );
    if (hasFailedDelivery) {
      return {
        variant: 'danger' as const,
        message:
          'One or more invitation emails failed to deliver. Verify backend SMTP settings and use Resend Invitation to retry.',
      };
    }

    return {
      variant: 'info' as const,
      message:
        'Invitations are emailed directly to the recipient with a secure single-use join link valid for 7 days.',
    };
  }, [items]);

  const handleCreateInvitation = async (payload: CreateInvitationPayload) => {
    if (!activeTenantId) return;
    const res = await dispatch(createInvitationThunk({ tenantId: activeTenantId, payload }));
    if (createInvitationThunk.fulfilled.match(res)) {
      notifyDeliveryOutcome(res.payload, 'create');
    } else {
      toast.error(res.payload?.message ?? 'Failed to create invitation');
      throw new Error('Failed');
    }
  };

  const resolveCopyableLink = (inv: Invitation): string | null => {
    if (inv.joinLink) {
      if (inv.joinLink.startsWith('/')) {
        return `${window.location.origin}${inv.joinLink}`;
      }
      return inv.joinLink;
    }
    if (env.apiMode === 'mock') {
      return `${window.location.origin}/businesses/join?code=${encodeURIComponent(inv.inviteCode)}`;
    }
    return null;
  };

  const handleCopyInviteLink = async (inv: Invitation) => {
    const link = resolveCopyableLink(inv);
    if (!link) {
      toast.error('Invite link is not available after email dispatch.');
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      toast.success(`Copied invite link (${inv.inviteCode})`);
    } catch {
      toast.info(`Invite Link: ${link}`);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!activeTenantId || !revokingInv) return;
    setRevoking(true);
    const res = await dispatch(
      revokeInvitationThunk({ tenantId: activeTenantId, invitationId: revokingInv.id }),
    );
    setRevoking(false);
    if (revokeInvitationThunk.fulfilled.match(res)) {
      toast.success('Invitation cancelled');
      setRevokingInv(null);
    } else {
      toast.error(res.payload?.message ?? 'Unable to cancel invitation');
    }
  };

  const buildRowActions = (inv: Invitation): DropdownItem[] => {
    const actions: DropdownItem[] = [];
    const copyableLink = resolveCopyableLink(inv);
    if (inv.status === 'pending' && copyableLink) {
      actions.push({
        id: 'copy-link',
        label: inv.deliveryStatus === 'dev_fallback' ? 'Copy Dev Invite Link' : 'Copy Invite Link',
        icon: <Copy className="h-3.5 w-3.5" />,
        onClick: () => void handleCopyInviteLink(inv),
      });
    }
    if (can('invitations.create') && (inv.status === 'pending' || inv.status === 'expired')) {
      actions.push({
        id: 'resend',
        label: inv.status === 'expired' ? 'Reactivate & Resend' : 'Resend Invitation',
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        onClick: async () => {
          if (!activeTenantId) return;
          const res = await dispatch(
            resendInvitationThunk({ tenantId: activeTenantId, invitationId: inv.id }),
          );
          if (resendInvitationThunk.fulfilled.match(res)) {
            notifyDeliveryOutcome(res.payload, 'resend');
          } else {
            toast.error(res.payload?.message ?? 'Unable to resend invitation');
          }
        },
      });
    }
    if (can('invitations.revoke') && inv.status === 'pending') {
      actions.push({
        id: 'revoke',
        label: 'Cancel Invitation',
        icon: <Ban className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: actions.length > 0,
        onClick: () => setRevokingInv(inv),
      });
    }
    return actions;
  };

  const renderDeliveryBadge = (row: Invitation) => {
    const key: InvitationDeliveryStatus =
      row.deliveryStatus ?? (env.apiMode === 'mock' ? 'simulated' : 'pending');
    const badge = deliveryBadgeMap[key];
    return (
      <div className="space-y-0.5">
        <Badge variant={badge.variant} dot>
          {badge.label}
        </Badge>
        {key === 'failed' && row.deliveryError && (
          <p className="max-w-[190px] truncate text-[11px] text-rose-600 dark:text-rose-400" title={row.deliveryError}>
            {row.deliveryError}
          </p>
        )}
      </div>
    );
  };

  const columns: TableColumn<Invitation>[] = [
    {
      key: 'invitee',
      header: 'Invitee',
      cell: (row) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{row.inviteeName}</p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">{row.inviteeEmail}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role & Department',
      cell: (row) => (
        <div>
          <Badge variant="neutral">{row.roleName}</Badge>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">{row.department}</p>
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Invite Code',
      cell: (row) => (
        <span className="font-mono text-xs text-slate-700 dark:text-zinc-300">
          {row.inviteCode}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => {
        const badge = statusBadgeMap[row.status];
        return (
          <Badge variant={badge.variant} dot>
            {badge.label}
          </Badge>
        );
      },
    },
    {
      key: 'delivery',
      header: 'Delivery',
      cell: (row) => renderDeliveryBadge(row),
    },
    {
      key: 'expires',
      header: 'Expires',
      cell: (row) => (
        <span className="text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
          {formatDate(row.expiresAt, activeTenant?.preferences.dateFormat)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => {
        const actions = buildRowActions(row);
        if (actions.length === 0) return null;
        return (
          <DropdownMenu
            items={actions}
            trigger={
              <Button variant="ghost" size="xs" aria-label={`Actions for ${row.inviteeName}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            }
          />
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Team Invitations"
        description="Invite wholesale staff, assign initial roles, and track invitation delivery and status."
        actions={
          can('invitations.create') ? (
            <Button
              leftIcon={<UserPlus className="h-4 w-4" />}
              onClick={() => setInviteModalOpen(true)}
            >
              Invite Employee
            </Button>
          ) : undefined
        }
      />

      <AlertBanner variant={bannerConfig.variant} message={bannerConfig.message} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search invitee name, email, or code..."
          className="sm:w-80"
        />

        <div className="w-full sm:w-48">
          <Select
            aria-label="Filter invitations by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | InvitationStatus)}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'pending', label: 'Pending' },
              { value: 'accepted', label: 'Accepted' },
              { value: 'expired', label: 'Expired' },
              { value: 'revoked', label: 'Revoked' },
            ]}
          />
        </div>
      </div>

      {loading && items.length === 0 ? (
        <TableSkeleton rows={4} cols={7} />
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          keyExtractor={(inv) => inv.id}
          emptyState={
            <EmptyState
              icon={<Mail className="h-5 w-5" />}
              title="No invitations found"
              description="Send an invitation to onboard a manager, sales executive, or staff member."
            />
          }
          mobileCardRenderer={(row) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    {row.inviteeName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">{row.inviteeEmail}</p>
                </div>
                <Badge variant={statusBadgeMap[row.status].variant} dot>
                  {statusBadgeMap[row.status].label}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-slate-600 dark:text-zinc-300">
                  {row.inviteCode}
                </span>
                {renderDeliveryBadge(row)}
              </div>
              {buildRowActions(row).length > 0 && (
                <div className="flex justify-end">
                  <DropdownMenu
                    items={buildRowActions(row)}
                    trigger={
                      <Button variant="outline" size="xs">
                        Actions
                      </Button>
                    }
                  />
                </div>
              )}
            </div>
          )}
        />
      )}

      <InviteEmployeeModal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        roles={roles}
        onInvite={handleCreateInvitation}
      />

      <ConfirmDialog
        open={Boolean(revokingInv)}
        onClose={() => setRevokingInv(null)}
        onConfirm={handleConfirmRevoke}
        loading={revoking}
        title="Cancel invitation?"
        description={`Revoking the invitation for ${revokingInv?.inviteeName} (${revokingInv?.inviteeEmail}) immediately invalidates invitation ${revokingInv?.inviteCode}.`}
        confirmLabel="Revoke Invitation"
      />
    </div>
  );
};
