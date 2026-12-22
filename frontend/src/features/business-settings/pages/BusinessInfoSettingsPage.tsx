import * as React from 'react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { AddressSettingsSection } from '@/features/business-settings/components/AddressSettingsSection';
import { TaxRegistrationSection } from '@/features/business-settings/components/TaxRegistrationSection';
import { fetchBusinessSettings } from '@/features/business-settings/slice/settingsSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export const BusinessInfoSettingsPage: React.FC = () => {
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
        title="Business Information"
        description="Maintain registered business address, GSTIN, PAN, and statutory registration IDs."
      />
      {data && (
        <div className="space-y-6">
          <AddressSettingsSection settings={data} />
          <TaxRegistrationSection settings={data} />
        </div>
      )}
    </div>
  );
};
