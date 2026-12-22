import * as React from 'react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { RegionalSettingsSection } from '@/features/business-settings/components/RegionalSettingsSection';
import { fetchBusinessSettings } from '@/features/business-settings/slice/settingsSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export const RegionalSettingsPage: React.FC = () => {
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
        title="Regional Settings"
        description="Configure default currency, timezone, financial year cycle, and date formatting."
      />
      {data && <RegionalSettingsSection settings={data} />}
    </div>
  );
};
