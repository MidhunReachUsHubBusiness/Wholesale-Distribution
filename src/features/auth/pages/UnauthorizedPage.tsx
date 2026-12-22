import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, ShieldX } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export const UnauthorizedPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeMembership } = useTenant();

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-zinc-950">
      <Card className="w-full max-w-md">
        <CardContent className="p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
            <ShieldX className="h-5 w-5" />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            403 &middot; Access Restricted
          </p>
          <h1 className="mt-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
            You don&apos;t have permission to view this page
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
            {activeMembership
              ? `Your current role (${activeMembership.roleName}) in ${activeMembership.tenantName} does not include access to this route.`
              : `Signed in as ${user?.email ?? 'guest'}. This resource requires elevated authorization.`}
          </p>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              variant="outline"
              onClick={() => navigate(-1)}
              leftIcon={<ArrowLeft className="h-4 w-4" />}
            >
              Go Back
            </Button>
            {activeMembership ? (
              <Button onClick={() => navigate('/app/dashboard')}>
                Back to Dashboard
              </Button>
            ) : (
              <Button
                onClick={() => navigate('/businesses')}
                leftIcon={<Building2 className="h-4 w-4" />}
              >
                My Businesses
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
