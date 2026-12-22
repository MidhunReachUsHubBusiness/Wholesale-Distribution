import * as React from 'react';
import { Check, Edit3 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { superAdminService } from '@/features/super-admin/services/superAdminService';
import {
  fetchPlatformSubscriptions,
  fetchTenantSubscriptions,
} from '@/features/super-admin/slice/superAdminSlice';
import type { ApiError } from '@/types/api';
import type { TenantSubscriptionRecord } from '@/types/superAdmin';
import { formatDate } from '@/utils/format';

const BILLING_BADGE: Record<
  TenantSubscriptionRecord['billingStatus'],
  { label: string; variant: BadgeVariant }
> = {
  active_mock: { label: 'Active (Mock)', variant: 'success' },
  trial_mock: { label: 'Trial (Mock)', variant: 'info' },
  past_due_mock: { label: 'Past Due (Mock)', variant: 'warning' },
  suspended: { label: 'Suspended', variant: 'danger' },
};

export const PlatformSubscriptionsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { subscriptions, tenantSubscriptions, loading } = useAppSelector((s) => s.superAdmin);

  const [editing, setEditing] = React.useState<TenantSubscriptionRecord | null>(null);
  const [planName, setPlanName] = React.useState<TenantSubscriptionRecord['planName']>('Growth');
  const [billingCycle, setBillingCycle] = React.useState<'monthly' | 'annual'>('monthly');
  const [billingStatus, setBillingStatus] =
    React.useState<TenantSubscriptionRecord['billingStatus']>('active_mock');
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    void dispatch(fetchPlatformSubscriptions());
    void dispatch(fetchTenantSubscriptions());
  }, [dispatch]);

  const openEditor = (row: TenantSubscriptionRecord) => {
    setEditing(row);
    setPlanName(row.planName);
    setBillingCycle(row.billingCycle);
    setBillingStatus(row.billingStatus);
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await superAdminService.updateTenantSubscription(editing.tenantId, {
        planName,
        billingCycle,
        billingStatus,
      });
      toast.success(`Updated mock subscription assignment for ${editing.tenantName}`);
      setEditing(null);
      await Promise.all([
        dispatch(fetchTenantSubscriptions()),
        dispatch(fetchPlatformSubscriptions()),
      ]);
    } catch (err) {
      const apiErr = err as ApiError;
      toast.error(apiErr.message ?? 'Could not update tenant subscription.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && subscriptions.length === 0) return <PageSkeleton />;

  const columns: TableColumn<TenantSubscriptionRecord>[] = [
    {
      key: 'tenant',
      header: 'Tenant Workspace',
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{r.tenantName}</p>
          <p className="text-xs text-slate-500">ID: {r.tenantId}</p>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Plan & Cycle',
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold text-slate-800 dark:text-zinc-200">{r.planName}</div>
          <div className="capitalize text-slate-500">{r.billingCycle} (Mock)</div>
        </div>
      ),
    },
    {
      key: 'usage',
      header: 'Seat / Branch Limits',
      cell: (r) => (
        <div className="space-y-0.5 text-xs text-slate-600 dark:text-zinc-300">
          <div>
            Seats: {r.currentSeats} / {r.seatLimit}
          </div>
          <div>
            Branches: {r.currentBranches} / {r.branchLimit}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Mock Billing Status',
      cell: (r) => {
        const meta = BILLING_BADGE[r.billingStatus];
        return <Badge variant={meta.variant}>{meta.label}</Badge>;
      },
    },
    {
      key: 'renewal',
      header: 'Mock Renewal',
      cell: (r) => <span className="text-xs text-slate-500">{formatDate(r.renewalDate)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (r) => (
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Edit3 className="h-3.5 w-3.5" />}
          onClick={() => openEditor(r)}
        >
          Manage
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subscriptions & Mock Billing Lifecycle"
        description="SaaS plan capacities and per-tenant subscription assignments."
        badge={<Badge variant="warning">Mock Billing Only</Badge>}
      />

      <AlertBanner
        variant="info"
        title="No Live Payment Gateway Connected"
        message="Plan assignments and billing statuses are managed in mock state for SaaS lifecycle verification. Stripe/Razorpay webhooks, dunning, and tax invoices require Django billing backend work."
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

      <Card>
        <CardHeader>
          <CardTitle>Tenant Subscription Assignments</CardTitle>
          <CardDescription>
            Changes sync the tenant's active plan entitlements and write a Platform Audit Log entry.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            columns={columns}
            data={tenantSubscriptions}
            keyExtractor={(r) => r.id}
            emptyState={
              <EmptyState
                title="No tenant subscriptions found"
                description="Onboard a tenant workspace to manage its plan assignment."
              />
            }
          />
        </CardContent>
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Manage Mock Subscription — ${editing?.tenantName ?? ''}`}
        description="Update assigned SaaS tier, billing cycle, or mock lifecycle state."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={() => void handleSave()}>
              Save Assignment
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <FormField label="Assigned Plan Tier" htmlFor="sub-plan">
            <Select
              id="sub-plan"
              value={planName}
              onChange={(e) =>
                setPlanName(e.target.value as TenantSubscriptionRecord['planName'])
              }
            >
              {subscriptions.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name} ({p.monthlyPriceLabel})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Billing Cycle" htmlFor="sub-cycle">
            <Select
              id="sub-cycle"
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value as 'monthly' | 'annual')}
            >
              <option value="monthly">Monthly (Mock)</option>
              <option value="annual">Annual (Mock)</option>
            </Select>
          </FormField>
          <FormField label="Mock Billing Lifecycle Status" htmlFor="sub-status">
            <Select
              id="sub-status"
              value={billingStatus}
              onChange={(e) =>
                setBillingStatus(e.target.value as TenantSubscriptionRecord['billingStatus'])
              }
            >
              <option value="active_mock">Active (Mock)</option>
              <option value="trial_mock">Trial (Mock)</option>
              <option value="past_due_mock">Past Due (Mock)</option>
              <option value="suspended">Suspended</option>
            </Select>
          </FormField>
        </div>
      </Modal>
    </div>
  );
};
