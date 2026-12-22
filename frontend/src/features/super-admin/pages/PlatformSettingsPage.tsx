import * as React from 'react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Switch } from '@/components/ui/Switch';
import {
  fetchPlatformSettings,
  updatePlatformSettingsThunk,
} from '@/features/super-admin/slice/superAdminSlice';
import type { PlatformSettings } from '@/types/superAdmin';

export const PlatformSettingsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { platformSettings } = useAppSelector((s) => s.superAdmin);
  const [form, setForm] = React.useState<PlatformSettings | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    void dispatch(fetchPlatformSettings());
  }, [dispatch]);

  React.useEffect(() => {
    if (platformSettings) {
      setForm(platformSettings);
    }
  }, [platformSettings]);

  if (!form) return <PageSkeleton />;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await dispatch(updatePlatformSettingsThunk(form));
    setSaving(false);
    if (updatePlatformSettingsThunk.fulfilled.match(res)) {
      toast.success('Platform settings saved');
    } else {
      toast.error(res.payload?.message ?? 'Failed to save platform settings');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Settings"
        description="Global SaaS registration, verification, and security defaults."
      />

      <form onSubmit={handleSave}>
        <Card>
          <CardHeader>
            <CardTitle>SaaS Global Configuration</CardTitle>
            <CardDescription>
              Applies across the Vantix platform administration layer.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Platform Name">
                <Input
                  value={form.platformName}
                  onChange={(e) => setForm({ ...form, platformName: e.target.value })}
                />
              </FormField>
              <FormField label="Support Contact Email">
                <Input
                  type="email"
                  value={form.supportEmail}
                  onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                />
              </FormField>
              <FormField label="Default Trial Window (Days)">
                <Input
                  type="number"
                  min={0}
                  max={90}
                  value={form.defaultTrialDays}
                  onChange={(e) =>
                    setForm({ ...form, defaultTrialDays: Number(e.target.value) || 0 })
                  }
                />
              </FormField>
              <FormField label="Session Idle Timeout (Minutes)">
                <Input
                  type="number"
                  min={10}
                  max={1440}
                  value={form.sessionTimeoutMinutes}
                  onChange={(e) =>
                    setForm({ ...form, sessionTimeoutMinutes: Number(e.target.value) || 60 })
                  }
                />
              </FormField>
            </div>

            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 px-4 dark:divide-zinc-800 dark:border-zinc-800">
              <div className="py-3.5">
                <Switch
                  label="Allow Self-Service Registration"
                  description="Allow new wholesale operators to register accounts directly."
                  checked={form.allowSelfRegistration}
                  onChange={(v) => setForm({ ...form, allowSelfRegistration: v })}
                />
              </div>
              <div className="py-3.5">
                <Switch
                  label="Require Email Verification"
                  description="Mandate email verification before creating or joining a business."
                  checked={form.requireEmailVerification}
                  onChange={(v) => setForm({ ...form, requireEmailVerification: v })}
                />
              </div>
              <div className="py-3.5">
                <Switch
                  label="Platform Maintenance Mode"
                  description="Display scheduled maintenance warning across tenant portals."
                  checked={form.maintenanceMode}
                  onChange={(v) => setForm({ ...form, maintenanceMode: v })}
                />
              </div>
            </div>
          </CardContent>

          <CardFooter>
            <Button type="submit" loading={saving}>
              Save Platform Settings
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
};
