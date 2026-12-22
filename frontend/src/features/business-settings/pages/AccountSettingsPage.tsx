import * as React from 'react';
import { PageHeader } from '@/components/common/PageHeader';
import { AccountSettingsSection } from '@/features/business-settings/components/AccountSettingsSection';

export const AccountSettingsPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Settings"
        description="Manage your personal user profile, password security, and session."
      />
      <AccountSettingsSection />
    </div>
  );
};
