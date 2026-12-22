import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ShieldAlert,
  Users,
  Workflow,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { fetchPlatformDashboard } from '@/features/super-admin/slice/superAdminSlice';
import { formatDate } from '@/utils/format';

export const PlatformDashboardPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { metrics, businesses, loading } = useAppSelector((s) => s.superAdmin);

  React.useEffect(() => {
    void dispatch(fetchPlatformDashboard());
  }, [dispatch]);

  if (loading && !metrics) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Dashboard"
        description="Monitor SaaS tenant adoption, registered users, and overall platform status."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/platform/usage">
              <Button variant="outline" size="sm">
                Usage Monitor
              </Button>
            </Link>
            <Link to="/platform/audit-logs">
              <Button variant="outline" size="sm">
                Audit Logs
              </Button>
            </Link>
            <Link to="/platform/businesses">
              <Button variant="outline" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                View All Tenants
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Businesses"
          value={metrics?.totalBusinesses ?? 0}
          hint={`${metrics?.activeBusinesses ?? 0} active · ${metrics?.suspendedBusinesses ?? 0} suspended`}
          icon={<Briefcase className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Platform Users"
          value={metrics?.totalUsers ?? 0}
          hint={`${metrics?.verifiedUsers ?? 0} verified emails`}
          icon={<Users className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Active Workspaces"
          value={metrics?.activeBusinesses ?? 0}
          hint="Live wholesale distribution tenants"
          icon={<CheckCircle2 className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Pending Setup"
          value={metrics?.pendingOnboarding ?? 0}
          hint="Tenants awaiting configuration"
          icon={<ShieldAlert className="h-4.5 w-4.5" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard
          label="Platform Automation Executions"
          value={metrics?.totalAutomationExecutions ?? 0}
          hint="Mock rule execution runs across active tenants (no worker daemon)"
          icon={<Workflow className="h-4.5 w-4.5" />}
        />
        <StatCard
          label="Tracked Domain Events"
          value={metrics?.totalDomainEvents ?? 0}
          hint="Operational metadata event count without exposing tenant PII"
          icon={<Activity className="h-4.5 w-4.5" />}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Wholesale Tenants</CardTitle>
          <CardDescription>
            Registered businesses across the Vantix Wholesale SaaS platform.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-slate-100 p-0 dark:divide-zinc-800">
          {businesses.slice(0, 5).map((biz) => (
            <div
              key={biz.id}
              className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/platform/businesses/${biz.id}`}
                    className="text-sm font-medium text-slate-900 hover:underline dark:text-zinc-100"
                  >
                    {biz.name}
                  </Link>
                  <Badge variant={biz.status === 'active' ? 'success' : 'danger'} dot>
                    {biz.status}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  Owner: {biz.ownerName} ({biz.ownerEmail}) &middot; {biz.employeeCount} employees &middot;{' '}
                  {biz.branchCount} branches
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant="neutral">{biz.planName}</Badge>
                <span className="text-xs text-slate-400 dark:text-zinc-500">
                  {formatDate(biz.createdAt)}
                </span>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};
