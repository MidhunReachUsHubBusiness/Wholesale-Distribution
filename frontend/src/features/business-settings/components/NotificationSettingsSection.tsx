import * as React from 'react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/store/hooks';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { Switch } from '@/components/ui/Switch';
import { updateNotificationSettingsThunk } from '@/features/business-settings/slice/settingsSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import type { BusinessSettings, NotificationPreferences } from '@/types/settings';

const PREF_ITEMS: {
  key: keyof NotificationPreferences;
  label: string;
  description: string;
  futureReady?: boolean;
}[] = [
  {
    key: 'emailNotifications',
    label: 'Email Notifications',
    description: 'Deliver operational alerts and account updates to configured business emails.',
  },
  {
    key: 'inAppNotifications',
    label: 'In-App Notifications',
    description: 'Display real-time alerts inside the workspace notification bell.',
  },
  {
    key: 'employeeNotifications',
    label: 'Employee & Invitation Alerts',
    description: 'Notify managers when invitations are accepted, expired, or roles change.',
  },
  {
    key: 'systemNotifications',
    label: 'System & Security Notices',
    description: 'Receive critical workspace security, maintenance, and policy notifications.',
  },
  {
    key: 'orderNotifications',
    label: 'Order Notifications',
    description: 'Wholesale sales order status updates and dispatch triggers.',
    futureReady: true,
  },
  {
    key: 'paymentNotifications',
    label: 'Payment Notifications',
    description: 'Distributor invoice settlements, credit limits, and payment reminders.',
    futureReady: true,
  },
];

export const NotificationSettingsSection: React.FC<{ settings: BusinessSettings }> = ({
  settings,
}) => {
  const dispatch = useAppDispatch();
  const { can } = usePermission();
  const canEdit = can('settings.update');

  const [prefs, setPrefs] = React.useState<NotificationPreferences>(settings.notifications);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    setPrefs(settings.notifications);
  }, [settings.notifications]);

  const isDirty = React.useMemo(() => {
    return (Object.keys(prefs) as (keyof NotificationPreferences)[]).some(
      (k) => prefs[k] !== settings.notifications[k],
    );
  }, [prefs, settings.notifications]);

  const handleSave = async () => {
    setSaving(true);
    const res = await dispatch(
      updateNotificationSettingsThunk({ tenantId: settings.tenantId, payload: prefs }),
    );
    setSaving(false);

    if (updateNotificationSettingsThunk.fulfilled.match(res)) {
      toast.success('Notification preferences updated');
    } else {
      toast.error(res.payload?.message ?? 'Failed to update notification settings');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notification Preferences</CardTitle>
        <CardDescription>
          Configure alert channels and event subscriptions for this business tenant.
        </CardDescription>
      </CardHeader>

      <CardContent className="divide-y divide-slate-100 dark:divide-zinc-800">
        {PREF_ITEMS.map((item) => (
          <div key={item.key} className="py-3.5 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">
                    {item.label}
                  </span>
                  {item.futureReady && <Badge variant="neutral">Phase 2 Ready</Badge>}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  {item.description}
                </p>
              </div>
              <Switch
                checked={prefs[item.key]}
                disabled={!canEdit}
                onChange={(checked) => setPrefs((prev) => ({ ...prev, [item.key]: checked }))}
              />
            </div>
          </div>
        ))}
      </CardContent>

      {canEdit && (
        <CardFooter>
          <Button
            variant="outline"
            disabled={!isDirty || saving}
            onClick={() => setPrefs(settings.notifications)}
          >
            Reset
          </Button>
          <Button loading={saving} disabled={!isDirty} onClick={() => void handleSave()}>
            Save Preferences
          </Button>
        </CardFooter>
      )}
    </Card>
  );
};
