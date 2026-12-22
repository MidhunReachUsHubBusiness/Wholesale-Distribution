import * as React from 'react';
import { Plug2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { superAdminService } from '@/features/super-admin/services/superAdminService';
import { fetchPlatformIntegrations } from '@/features/super-admin/slice/superAdminSlice';
import type { ApiError } from '@/types/api';
import type { PlatformIntegrationItem } from '@/types/superAdmin';
import { formatDateTime } from '@/utils/format';

const STATUS_BADGE: Record<
  PlatformIntegrationItem['status'],
  { label: string; variant: BadgeVariant }
> = {
  mock_active: { label: 'Mock Active', variant: 'success' },
  not_connected: { label: 'Not Connected', variant: 'neutral' },
  maintenance: { label: 'Maintenance', variant: 'warning' },
};

export const PlatformIntegrationsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { integrations, loading } = useAppSelector((s) => s.superAdmin);
  const [updatingKey, setUpdatingKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    void dispatch(fetchPlatformIntegrations());
  }, [dispatch]);

  const handleStatusChange = async (
    item: PlatformIntegrationItem,
    status: PlatformIntegrationItem['status'],
  ) => {
    setUpdatingKey(item.key);
    try {
      await superAdminService.updateIntegration(item.key, { status });
      toast.success(`${item.name} set to ${STATUS_BADGE[status].label}`);
      await dispatch(fetchPlatformIntegrations());
    } catch (err) {
      const apiErr = err as ApiError;
      toast.error(apiErr.message ?? 'Could not update integration status.');
    } finally {
      setUpdatingKey(null);
    }
  };

  if (loading && integrations.length === 0) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Integration Boundaries"
        description="Manage external messaging, ERP, and payment integration boundaries at SaaS level."
        badge={<Badge variant="warning">Mock Connectors</Badge>}
        actions={
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void dispatch(fetchPlatformIntegrations())}
          >
            Refresh
          </Button>
        }
      />

      <AlertBanner
        variant="warning"
        title="No Live External Credentials or Webhooks Configured"
        message="All integration states here represent mock API boundaries. Live WhatsApp Cloud API, SMTP/SES relays, GSTN/e-Invoice GSP, and Stripe/Razorpay webhooks require Django secret management and worker callbacks."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {integrations.map((item) => {
          const meta = STATUS_BADGE[item.status];
          return (
            <Card key={item.key}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plug2 className="h-4 w-4 text-brand-600" />
                    <CardTitle className="text-base">{item.name}</CardTitle>
                  </div>
                  <Badge variant={meta.variant}>{meta.label}</Badge>
                </div>
                <CardDescription>
                  Category: <span className="capitalize">{item.category.replace('_', ' ')}</span>{' '}
                  • Enabled tenants: {item.enabledTenantsCount}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <p className="text-slate-600 dark:text-zinc-300">{item.description}</p>
                <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-slate-400">
                    Last checked: {formatDateTime(item.lastCheckedAt)}
                  </span>
                  <Select
                    aria-label={`Status for ${item.name}`}
                    disabled={updatingKey === item.key}
                    value={item.status}
                    onChange={(e) =>
                      void handleStatusChange(
                        item,
                        e.target.value as PlatformIntegrationItem['status'],
                      )
                    }
                  >
                    <option value="mock_active">Mock Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="not_connected">Not Connected</option>
                  </Select>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
