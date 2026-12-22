import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Plus, ShieldAlert, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { BusinessCard } from '@/features/tenants/components/BusinessCard';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import {
  fetchMemberships,
  fetchTenantContext,
  switchTenantContext,
} from '@/features/tenants/slice/tenantSlice';
import type { UserBusinessMembership } from '@/types/tenant';

export const BusinessSelectionPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { memberships, activeTenantId, loadingMemberships } = useTenant();
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    void dispatch(fetchMemberships());
  }, [dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return memberships;
    return memberships.filter(
      (m) =>
        m.tenantName.toLowerCase().includes(q) ||
        m.tenantCategory.toLowerCase().includes(q) ||
        m.roleName.toLowerCase().includes(q),
    );
  }, [memberships, search]);

  const handleOpenBusiness = async (membership: UserBusinessMembership) => {
    dispatch(switchTenantContext(membership.tenantId));
    await dispatch(fetchTenantContext(membership.tenantId));
    toast.success(`Opened ${membership.tenantName}`);
    navigate('/app/dashboard');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Select a Business Workspace"
        description="Choose a wholesale company to manage, onboard a new tenant, or join an existing team via invitation."
        actions={
          <>
            <Link to="/businesses/join">
              <Button variant="outline" leftIcon={<UserPlus className="h-4 w-4" />}>
                Join Existing Business
              </Button>
            </Link>
            <Link to="/businesses/new">
              <Button leftIcon={<Plus className="h-4 w-4" />}>Create New Business</Button>
            </Link>
          </>
        }
      />

      {user?.isPlatformAdmin && (
        <AlertBanner
          variant="info"
          title="SaaS Platform Administrator Access"
          message="You have SaaS Platform Owner privileges. Manage platform-wide tenants, users, and settings from the Super Admin console."
          action={
            <Link to="/platform/dashboard">
              <Button size="sm" leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}>
                Open Platform Console
              </Button>
            </Link>
          }
        />
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search businesses by name, category, or role..."
          className="sm:w-80"
        />
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          {filtered.length} {filtered.length === 1 ? 'business' : 'businesses'} available
        </p>
      </div>

      {loadingMemberships && memberships.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" />}
          title={search ? 'No matching businesses' : 'You are not part of any business yet'}
          description={
            search
              ? 'Try clearing your search filter or create a new wholesale workspace.'
              : 'Create your wholesale distribution workspace or accept an invitation code from your team.'
          }
          action={
            <div className="flex flex-wrap justify-center gap-2.5">
              <Link to="/businesses/join">
                <Button variant="outline" size="sm">
                  Join via Invitation
                </Button>
              </Link>
              <Link to="/businesses/new">
                <Button size="sm">Create Business</Button>
              </Link>
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((membership) => (
            <BusinessCard
              key={membership.tenantId}
              membership={membership}
              isCurrent={membership.tenantId === activeTenantId}
              onOpen={(m) => void handleOpenBusiness(m)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
