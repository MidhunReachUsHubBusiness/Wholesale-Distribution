import * as React from 'react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { GeneralSettingsSection } from '@/features/business-settings/components/GeneralSettingsSection';
import { fetchBusinessSettings } from '@/features/business-settings/slice/settingsSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export const GeneralSettingsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { data, loading } = useAppSelector((s) => s.settings);

  React.useEffect(() => {
    if (activeTenantId && (!data || data.tenantId !== activeTenantId)) {
      void dispatch(fetchBusinessSettings(activeTenantId));
    }
  }, [activeTenantId, data, dispatch]);

  if (loading && !data) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="General Settings"
        description="Manage your wholesale company identity, logo, and primary contact channels."
      />
      {data && <GeneralSettingsSection settings={data} />}
    </div>
  );
};
