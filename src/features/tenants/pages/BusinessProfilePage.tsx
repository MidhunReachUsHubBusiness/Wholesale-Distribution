import * as React from 'react';
import { Link } from 'react-router-dom';
import { Building2, Globe, Mail, MapPin, Pencil, Phone, ShieldCheck } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatDate } from '@/utils/format';

export const BusinessProfilePage: React.FC = () => {
  const { activeTenant } = useTenant();
  const { can } = usePermission();

  if (!activeTenant) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Profile"
        description="Official wholesale entity identity, primary address, registration, and fiscal defaults."
        actions={
          can('settings.update') ? (
            <Link to="/app/settings/general">
              <Button size="sm" variant="outline" leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                Edit in Settings
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <Avatar
                src={activeTenant.logoUrl}
                name={activeTenant.name}
                size="xl"
                rounded="lg"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                    {activeTenant.name}
                  </h2>
                  <Badge variant={activeTenant.status === 'active' ? 'success' : 'warning'} dot>
                    {activeTenant.status === 'active' ? 'Active' : activeTenant.status}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  {activeTenant.businessType} &middot; {activeTenant.category}
                </p>
                <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                  {activeTenant.description}
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-slate-400" />
              Contact &amp; Communication
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <ProfileRow label="Primary Contact" value={activeTenant.contactPerson} />
            <ProfileRow
              label="Business Email"
              value={activeTenant.email}
              icon={<Mail className="h-3.5 w-3.5 text-slate-400" />}
            />
            <ProfileRow
              label="Phone Number"
              value={activeTenant.phone}
              icon={<Phone className="h-3.5 w-3.5 text-slate-400" />}
            />
            <ProfileRow
              label="Website"
              value={activeTenant.website || 'Not provided'}
              icon={<Globe className="h-3.5 w-3.5 text-slate-400" />}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-slate-400" />
              Headquarters Address
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <ProfileRow label="Address Line 1" value={activeTenant.address.addressLine1} />
            {activeTenant.address.addressLine2 && (
              <ProfileRow label="Address Line 2" value={activeTenant.address.addressLine2} />
            )}
            <ProfileRow
              label="City / State"
              value={`${activeTenant.address.city}, ${activeTenant.address.state}`}
            />
            <ProfileRow
              label="Country / Postal"
              value={`${activeTenant.address.country} — ${activeTenant.address.postalCode}`}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-400" />
              Tax &amp; Legal Registration
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <ProfileRow
              label="Registration Type"
              value={activeTenant.registration.taxRegistrationType}
            />
            <ProfileRow
              label="GSTIN"
              value={activeTenant.registration.gstin || 'Not provided'}
              mono
            />
            <ProfileRow
              label="PAN"
              value={activeTenant.registration.pan || 'Not provided'}
              mono
            />
            <ProfileRow
              label="Registration No."
              value={activeTenant.registration.registrationNumber || 'Not provided'}
              mono
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Regional &amp; Fiscal Configuration</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <ProfileRow label="Default Currency" value={activeTenant.preferences.currency} />
            <ProfileRow label="Timezone" value={activeTenant.preferences.timezone} />
            <ProfileRow
              label="Financial Year Start"
              value={activeTenant.preferences.financialYearStart}
            />
            <ProfileRow
              label="Date / Time Format"
              value={`${activeTenant.preferences.dateFormat} (${activeTenant.preferences.timeFormat})`}
            />
            <ProfileRow
              label="Onboarded On"
              value={formatDate(activeTenant.createdAt, activeTenant.preferences.dateFormat)}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

const ProfileRow: React.FC<{
  label: string;
  value: string;
  icon?: React.ReactNode;
  mono?: boolean;
}> = ({ label, value, icon, mono }) => (
  <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-800/80">
    <span className="text-slate-500 dark:text-zinc-400 shrink-0">{label}</span>
    <span
      className={`flex items-center gap-1.5 text-right font-medium text-slate-900 dark:text-zinc-100 ${mono ? 'font-mono' : ''}`}
    >
      {icon}
      <span>{value}</span>
    </span>
  </div>
);
