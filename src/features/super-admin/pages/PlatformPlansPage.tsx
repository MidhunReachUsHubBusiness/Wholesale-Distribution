import * as React from 'react';
import { Edit3, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Switch } from '@/components/ui/Switch';
import { superAdminService } from '@/features/super-admin/services/superAdminService';
import { fetchPlatformSubscriptions } from '@/features/super-admin/slice/superAdminSlice';
import type { ApiError } from '@/types/api';
import type { PlatformFeatureKey, SubscriptionPlanOverview } from '@/types/superAdmin';

const FEATURE_LABELS: Array<{ key: PlatformFeatureKey; label: string }> = [
  { key: 'inventory_batches', label: 'Warehouse Batches & Expiry' },
  { key: 'fulfilment', label: 'Picking, Packing & Dispatch' },
  { key: 'double_entry_accounting', label: 'Double-Entry GL Accounting' },
  { key: 'logistics', label: 'Delivery Tracking & POD' },
  { key: 'automation', label: 'Event & Scheduled Automation' },
  { key: 'analytics_executive', label: 'Executive & Operational BI' },
  { key: 'analytics_forecasting', label: 'Run-Rate Demand Forecasting' },
  { key: 'custom_reports', label: 'Custom Report Builder & Exports' },
];

export const PlatformPlansPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { subscriptions, loading } = useAppSelector((s) => s.superAdmin);

  const [editing, setEditing] = React.useState<SubscriptionPlanOverview | null>(null);
  const [priceLabel, setPriceLabel] = React.useState('');
  const [maxEmployeesLimit, setMaxEmployeesLimit] = React.useState(15);
  const [maxBranchesLimit, setMaxBranchesLimit] = React.useState(1);
  const [isActive, setIsActive] = React.useState(true);
  const [features, setFeatures] = React.useState<PlatformFeatureKey[]>([]);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    void dispatch(fetchPlatformSubscriptions());
  }, [dispatch]);

  const openEditor = (plan: SubscriptionPlanOverview) => {
    setEditing(plan);
    setPriceLabel(plan.monthlyPriceLabel);
    setMaxEmployeesLimit(plan.maxEmployeesLimit);
    setMaxBranchesLimit(plan.maxBranchesLimit);
    setIsActive(plan.isActive);
    setFeatures([...plan.enabledFeatures]);
  };

  const toggleFeature = (key: PlatformFeatureKey) => {
    setFeatures((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await superAdminService.updatePlan(editing.id, {
        monthlyPriceLabel: priceLabel,
        maxEmployeesLimit,
        maxBranchesLimit,
        isActive,
        enabledFeatures: features,
      });
      toast.success(`Updated mock entitlements for ${editing.name} plan`);
      setEditing(null);
      await dispatch(fetchPlatformSubscriptions());
    } catch (err) {
      const apiErr = err as ApiError;
      toast.error(apiErr.message ?? 'Could not update plan.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && subscriptions.length === 0) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plans & Feature Entitlements"
        description="Configure SaaS tier limits and feature-flag entitlements in the mock catalog."
        badge={<Badge variant="warning">Mock Catalog</Badge>}
      />

      <AlertBanner
        variant="info"
        message="Feature entitlements and seat/branch caps here apply to mock platform catalogs. Production enforcement requires Django middleware & billing subscription webhooks."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {subscriptions.map((plan) => (
          <Card key={plan.id}>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-brand-600" />
                  <CardTitle>{plan.name}</CardTitle>
                </div>
                <Badge variant={plan.isActive ? 'success' : 'neutral'}>
                  {plan.isActive ? 'Active' : 'Archived'}
                </Badge>
              </div>
              <CardDescription>{plan.monthlyPriceLabel}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
                <p className="font-medium text-slate-900 dark:text-zinc-100">
                  Max Employees: {plan.maxEmployeesLimit}
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-zinc-400">
                  Max Branches: {plan.maxBranchesLimit} • Assigned Tenants:{' '}
                  {plan.activeTenantCount}
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="font-semibold uppercase tracking-wide text-slate-500">
                  Enabled Feature Flags ({plan.enabledFeatures.length}/{FEATURE_LABELS.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {plan.enabledFeatures.map((key) => {
                    const meta = FEATURE_LABELS.find((f) => f.key === key);
                    return (
                      <Badge key={key} variant="neutral">
                        {meta?.label ?? key}
                      </Badge>
                    );
                  })}
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                className="w-full"
                leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                onClick={() => openEditor(plan)}
              >
                Configure Limits & Features
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Edit Plan — ${editing?.name ?? ''}`}
        description="Update seat caps, branch caps, price label, and enabled Phase 2-6 feature flags."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={() => void handleSave()}>
              Save Plan
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <FormField label="Display Price Label (Mock)" htmlFor="plan-price">
            <Input
              id="plan-price"
              value={priceLabel}
              onChange={(e) => setPriceLabel(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Max Employees Limit" htmlFor="plan-emp">
              <Input
                id="plan-emp"
                type="number"
                min={1}
                value={maxEmployeesLimit}
                onChange={(e) => setMaxEmployeesLimit(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
            <FormField label="Max Branches Limit" htmlFor="plan-br">
              <Input
                id="plan-br"
                type="number"
                min={1}
                value={maxBranchesLimit}
                onChange={(e) => setMaxBranchesLimit(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 dark:border-zinc-800">
            <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">
              Plan Available for Assignment
            </span>
            <Switch checked={isActive} onChange={setIsActive} />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Enabled Capabilities
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {FEATURE_LABELS.map((item) => (
                <Checkbox
                  key={item.key}
                  label={item.label}
                  checked={features.includes(item.key)}
                  onChange={() => toggleFeature(item.key)}
                />
              ))}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
