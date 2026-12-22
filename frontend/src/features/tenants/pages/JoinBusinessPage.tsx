import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Check, Clock, ShieldCheck, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { env } from '@/config/env';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { invitationService } from '@/features/invitations/services/invitationService';
import {
  fetchMemberships,
  fetchTenantContext,
  switchTenantContext,
} from '@/features/tenants/slice/tenantSlice';
import type { ApiError } from '@/types/api';
import type { InvitationLookupResult, InvitationStatus } from '@/types/invitation';
import { formatDateTime } from '@/utils/format';

const statusBadgeMap: Record<InvitationStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: 'Pending', variant: 'warning' },
  accepted: { label: 'Accepted', variant: 'success' },
  rejected: { label: 'Declined', variant: 'danger' },
  expired: { label: 'Expired', variant: 'neutral' },
  revoked: { label: 'Revoked', variant: 'danger' },
};

export const JoinBusinessPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const initialCode = searchParams.get('code') ?? '';
  const [code, setCode] = React.useState(initialCode);
  const [activeCode, setActiveCode] = React.useState(initialCode);
  const [lookingUp, setLookingUp] = React.useState(false);
  const [acting, setActing] = React.useState(false);
  const [lookupError, setLookupError] = React.useState<string | null>(null);
  const [lookupResult, setLookupResult] = React.useState<InvitationLookupResult | null>(null);

  const performLookup = React.useCallback(async (inviteCode: string) => {
    const trimmed = inviteCode.trim();
    if (!trimmed) return;
    setLookingUp(true);
    setLookupError(null);
    try {
      const res = await invitationService.lookupByCode(trimmed);
      setActiveCode(trimmed);
      setLookupResult(res);
    } catch (err) {
      setLookupResult(null);
      setLookupError((err as ApiError).message || 'Could not locate invitation.');
    } finally {
      setLookingUp(false);
    }
  }, []);

  React.useEffect(() => {
    if (initialCode) {
      void performLookup(initialCode);
    }
  }, [initialCode, performLookup]);

  const handleSubmitLookup = (e: React.FormEvent) => {
    e.preventDefault();
    void performLookup(code);
  };

  const handleAccept = async () => {
    if (!lookupResult || !activeCode) return;
    setActing(true);
    try {
      const res = await invitationService.acceptByCode(activeCode);
      await dispatch(fetchMemberships());
      if (res.membership) {
        dispatch(switchTenantContext(res.membership.tenantId));
        await dispatch(fetchTenantContext(res.membership.tenantId));
        toast.success(`Joined ${res.membership.tenantName} as ${res.membership.roleName}`);
        navigate('/app/dashboard', { replace: true });
      } else {
        navigate('/businesses', { replace: true });
      }
    } catch (err) {
      toast.error((err as ApiError).message || 'Failed to accept invitation.');
    } finally {
      setActing(false);
    }
  };

  const handleReject = async () => {
    if (!lookupResult || !activeCode) return;
    setActing(true);
    try {
      const res = await invitationService.rejectByCode(activeCode);
      setLookupResult({
        invitation: res.invitation,
        canAccept: false,
        reason: 'You declined this invitation.',
      });
      toast.info('Invitation declined');
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to reject invitation.');
    } finally {
      setActing(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Join an Existing Business"
        description="Enter an authorized invitation code or open an invite link to join a wholesale team."
        actions={
          <Link to="/businesses">
            <Button variant="outline" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Businesses
            </Button>
          </Link>
        }
      />

      {env.apiMode === 'mock' && user?.email === 'aarav@apexwholesale.in' && (
        <AlertBanner
          variant="info"
          title="Active Invitation Available in Mock Mode"
          message="Horizon Building Materials Co. has sent a private invitation to aarav@apexwholesale.in."
          action={
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setCode('INV-HORIZON-2026');
                void performLookup('INV-HORIZON-2026');
              }}
            >
              Use INV-HORIZON-2026
            </Button>
          }
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Verify Invitation Code</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmitLookup} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <FormField label="Invitation Code" htmlFor="join-code" className="flex-1">
              <Input
                id="join-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. INV-HORIZON-2026"
                className="font-mono uppercase"
              />
            </FormField>
            <Button type="submit" loading={lookingUp} disabled={!code.trim()}>
              Lookup Invitation
            </Button>
          </form>

          {lookupError && <AlertBanner variant="danger" message={lookupError} className="mt-4" />}
        </CardContent>
      </Card>

      {lookupResult && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200">
                  <Building2 className="h-4.5 w-4.5" />
                </div>
                <div>
                  <CardTitle>{lookupResult.invitation.tenantName}</CardTitle>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {lookupResult.invitation.tenantCategory}
                  </p>
                </div>
              </div>
              <Badge variant={statusBadgeMap[lookupResult.invitation.status].variant} dot>
                {statusBadgeMap[lookupResult.invitation.status].label}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  <UserCheck className="h-3.5 w-3.5" />
                  Invited By
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  {lookupResult.invitation.invitedByName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {lookupResult.invitation.invitedByEmail}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Assigned Role &amp; Department
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  {lookupResult.invitation.roleName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Department: {lookupResult.invitation.department}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <Clock className="h-3.5 w-3.5" />
              <span>Expires: {formatDateTime(lookupResult.invitation.expiresAt)}</span>
            </div>

            {lookupResult.invitation.message && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs italic text-slate-700 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300">
                &ldquo;{lookupResult.invitation.message}&rdquo;
              </div>
            )}

            {!lookupResult.canAccept && lookupResult.reason && (
              <AlertBanner variant="warning" message={lookupResult.reason} />
            )}
          </CardContent>

          {lookupResult.canAccept && (
            <CardFooter className="justify-end">
              <Button
                variant="outline"
                disabled={acting}
                onClick={() => void handleReject()}
                leftIcon={<X className="h-4 w-4" />}
              >
                Decline Invitation
              </Button>
              <Button
                loading={acting}
                onClick={() => void handleAccept()}
                leftIcon={<Check className="h-4 w-4" />}
              >
                Accept &amp; Join Business
              </Button>
            </CardFooter>
          )}
        </Card>
      )}
    </div>
  );
};
