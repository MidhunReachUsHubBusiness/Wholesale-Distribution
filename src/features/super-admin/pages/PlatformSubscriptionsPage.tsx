import * as React from 'react';
import { Check } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { fetchPlatformSubscriptions } from '@/features/super-admin/slice/superAdminSlice';

export const PlatformSubscriptionsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { subscriptions, loading } = useAppSelector((s) => s.superAdmin);

  React.useEffect(() => {
    void dispatch(fetchPlatformSubscriptions());
  }, [dispatch]);

  if (loading && subscriptions.length === 0) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subscription Overview"
        description="Read-only SaaS plan capacity summary across onboarded wholesale tenants."
        badge={<Badge variant="neutral">Read-Only Placeholder</Badge>}
      />

      <AlertBanner
        variant="info"
        message="Subscription billing, invoicing, and payment gateways are intentionally deferred beyond Phase 1."
      />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {subscriptions.map((plan) => (
          <Card key={plan.id}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>{plan.name}</CardTitle>
                <Badge variant="accent">{plan.activeTenantCount} tenants</Badge>
              </div>
              <CardDescription>{plan.monthlyPriceLabel}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                <p className="font-medium text-slate-800 dark:text-zinc-200">
                  {plan.maxEmployees}
                </p>
                <p className="text-slate-500 dark:text-zinc-400">{plan.maxBranches}</p>
              </div>
              <ul className="space-y-1.5">
                {plan.highlights.map((h) => (
                  <li key={h} className="flex items-center gap-2 text-slate-600 dark:text-zinc-300">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};
