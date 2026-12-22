import * as React from 'react';
import { Link } from 'react-router-dom';
import { Bell, Mail, MessageSquare, PhoneCall } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { communicationsService } from '@/features/communications/services/communicationsService';
import {
  fetchChannelProviders,
  fetchRecipientConsents,
} from '@/features/communications/slice/communicationsSlice';
import type {
  CommunicationChannelProviderConfig,
  RecipientChannelConsent,
} from '@/features/communications/types/communications';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

export const ChannelsProvidersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const canManage = can('communications.manage_providers');

  const { providers, consents, loading, error } = useAppSelector((s) => s.communications);
  const [updating, setUpdating] = React.useState(false);

  const loadAll = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchChannelProviders(activeTenantId));
    void dispatch(fetchRecipientConsents(activeTenantId));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const toggleProvider = async (prov: CommunicationChannelProviderConfig, enabled: boolean) => {
    if (!activeTenantId) return;
    setUpdating(true);
    try {
      await communicationsService.updateProvider(activeTenantId, prov.channel, { enabled });
      toast.success(`${prov.displayProviderName} ${enabled ? 'enabled' : 'disabled'}.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update provider config');
    } finally {
      setUpdating(false);
    }
  };

  const toggleConsent = async (
    consent: RecipientChannelConsent,
    field: 'emailOptIn' | 'smsOptIn' | 'whatsappOptIn',
    value: boolean,
  ) => {
    if (!activeTenantId) return;
    setUpdating(true);
    try {
      await communicationsService.updateConsent(activeTenantId, {
        recipientType: consent.recipientType,
        recipientId: consent.recipientId,
        [field]: value,
      });
      toast.success(`Updated consent preferences for ${consent.recipientName}.`);
      loadAll();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update consent');
    } finally {
      setUpdating(false);
    }
  };

  const consentCols: TableColumn<RecipientChannelConsent>[] = [
    {
      key: 'party',
      header: 'Recipient',
      cell: (c) => (
        <div>
          <p className="font-medium text-xs">{c.recipientName}</p>
          <p className="text-[11px] text-slate-500 capitalize">
            {c.recipientType} • {c.contactSummary}
          </p>
        </div>
      ),
    },
    {
      key: 'wa',
      header: 'WhatsApp Opt-In',
      cell: (c) => (
        <Switch
          checked={c.whatsappOptIn}
          disabled={!canManage || updating}
          onChange={(v) => void toggleConsent(c, 'whatsappOptIn', v)}
        />
      ),
    },
    {
      key: 'email',
      header: 'Email Opt-In',
      cell: (c) => (
        <Switch
          checked={c.emailOptIn}
          disabled={!canManage || updating}
          onChange={(v) => void toggleConsent(c, 'emailOptIn', v)}
        />
      ),
    },
    {
      key: 'sms',
      header: 'SMS Opt-In',
      cell: (c) => (
        <Switch
          checked={c.smsOptIn}
          disabled={!canManage || updating}
          onChange={(v) => void toggleConsent(c, 'smsOptIn', v)}
        />
      ),
    },
  ];

  const iconForChannel = (ch: string) =>
    ch === 'whatsapp' ? (
      <MessageSquare className="h-4 w-4 text-emerald-500" />
    ) : ch === 'email' ? (
      <Mail className="h-4 w-4 text-indigo-500" />
    ) : ch === 'sms' ? (
      <PhoneCall className="h-4 w-4 text-amber-500" />
    ) : (
      <Bell className="h-4 w-4 text-slate-500" />
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Channels, Mock Providers &amp; Consent"
        description="Integration boundary contracts for WhatsApp Business, Email, SMS, and In-App notifications alongside tenant notification preferences."
        actions={
          <Link to="/app/settings/notifications">
            <Button size="sm" variant="outline">
              Tenant Notification Settings
            </Button>
          </Link>
        }
      />

      <AlertBanner
        variant="warning"
        title="Phase 5 Mock Provider Notice"
        message="WhatsApp Cloud API, SMTP, and DLT SMS cards configure frontend mock boundaries only. Real template verification, webhook delivery receipts, and encrypted provider secrets live in the Django backend."
      />

      {error && <AlertBanner variant="danger" title="Error loading providers" message={error} />}

      {loading && providers.length === 0 ? (
        <TableSkeleton />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {providers.map((prov) => (
            <Card key={prov.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      {iconForChannel(prov.channel)}
                      {prov.displayProviderName}
                    </CardTitle>
                    <CardDescription className="mt-1">
                      Sender: <span className="font-mono">{prov.senderIdentifier}</span> •{' '}
                      {prov.businessAccountLabel}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="neutral">Mock Adapter</Badge>
                    <Switch
                      checked={prov.enabled}
                      disabled={!canManage || updating}
                      onChange={(checked) => void toggleProvider(prov, checked)}
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Approved Payload Templates (Sanitized)
                </p>
                {prov.supportedTemplates.map((tpl) => (
                  <div
                    key={tpl.code}
                    className="rounded-lg border border-slate-100 p-2.5 text-xs dark:border-zinc-800"
                  >
                    <p className="font-medium">
                      {tpl.label} <span className="font-mono text-[11px] text-slate-400">({tpl.code})</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{tpl.samplePreview}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Customer &amp; Supplier Channel Consent Registry</CardTitle>
          <CardDescription>
            Disabling consent for a channel skips automated and manual mock deliveries while logging an auditable skipped outcome.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable<RecipientChannelConsent>
            data={consents}
            columns={consentCols}
            keyExtractor={(c) => c.id}
          />
        </CardContent>
      </Card>
    </div>
  );
};
