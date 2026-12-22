import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldBan, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import {
  fetchPlatformBusinessDetail,
  updatePlatformBusinessStatusThunk,
} from '@/features/super-admin/slice/superAdminSlice';
import { formatDate } from '@/utils/format';

export const PlatformBusinessDetailPage: React.FC = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  const dispatch = useAppDispatch();
  const { selectedBusinessDetail, loading } = useAppSelector((s) => s.superAdmin);
  const [toggling, setToggling] = React.useState(false);

  React.useEffect(() => {
    if (tenantId) {
      void dispatch(fetchPlatformBusinessDetail(tenantId));
    }
  }, [tenantId, dispatch]);

  if (loading || !selectedBusinessDetail || selectedBusinessDetail.tenant.id !== tenantId) {
    return <PageSkeleton />;
  }

  const { tenant, owner, branches } = selectedBusinessDetail;

  const handleToggleStatus = async () => {
    setToggling(true);
    const nextStatus = tenant.status === 'suspended' ? 'active' : 'suspended';
    const res = await dispatch(
      updatePlatformBusinessStatusThunk({ tenantId: tenant.id, status: nextStatus }),
    );
    setToggling(false);
    if (updatePlatformBusinessStatusThunk.fulfilled.match(res)) {
      toast.success(`Tenant status changed to ${nextStatus}`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={tenant.name}
        description={`${tenant.businessType} · ${tenant.category}`}
        badge={
          <Badge variant={tenant.status === 'active' ? 'success' : 'danger'} dot>
            {tenant.status}
          </Badge>
        }
        actions={
          <>
            <Link to="/platform/businesses">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All Businesses
              </Button>
            </Link>
            <Button
              size="sm"
              variant={tenant.status === 'suspended' ? 'primary' : 'danger'}
              loading={toggling}
              onClick={() => void handleToggleStatus()}
              leftIcon={
                tenant.status === 'suspended' ? (
                  <ShieldCheck className="h-3.5 w-3.5" />
                ) : (
                  <ShieldBan className="h-3.5 w-3.5" />
                )
              }
            >
              {tenant.status === 'suspended' ? 'Reactivate Tenant' : 'Suspend Tenant'}
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tenant Overview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="Tenant ID" value={tenant.id} mono />
            <Row label="Plan Tier (Placeholder)" value={tenant.planName} />
            <Row label="Employees" value={String(tenant.employeeCount)} />
            <Row label="Branches" value={String(tenant.branchCount)} />
            <Row label="Primary Email" value={tenant.email} />
            <Row label="GSTIN" value={tenant.registration.gstin || '—'} mono />
            <Row label="Onboarded" value={formatDate(tenant.createdAt)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Primary Account Owner</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <Row label="Full Name" value={owner?.fullName ?? tenant.contactPerson} />
            <Row label="Email" value={owner?.email ?? tenant.email} />
            <Row label="Phone" value={owner?.phone ?? tenant.phone} />
            <Row label="City / Country" value={`${tenant.address.city}, ${tenant.address.country}`} />
            <Row label="Currency" value={tenant.preferences.currency} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Configured Branches ({branches.length})</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-slate-100 p-0 dark:divide-zinc-800">
          {branches.map((branch) => (
            <div key={branch.id} className="flex items-center justify-between px-5 py-3 text-xs">
              <div>
                <p className="font-medium text-slate-900 dark:text-zinc-100">
                  {branch.name}{' '}
                  <span className="font-mono text-slate-400">({branch.code})</span>
                </p>
                <p className="text-slate-500 dark:text-zinc-400">
                  {branch.city}, {branch.state}, {branch.country}
                </p>
              </div>
              <Badge variant={branch.isPrimary ? 'accent' : 'neutral'}>
                {branch.isPrimary ? 'Primary' : branch.type}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-800">
    <span className="text-slate-500 dark:text-zinc-400">{label}</span>
    <span className={`font-medium text-slate-900 dark:text-zinc-100 ${mono ? 'font-mono' : ''}`}>
      {value}
    </span>
  </div>
);
