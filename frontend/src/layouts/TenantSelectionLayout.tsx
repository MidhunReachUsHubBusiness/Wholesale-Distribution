import * as React from 'react';
import { Link, Outlet } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { UserMenu } from '@/components/layout/UserMenu';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/hooks/useAuth';

export const TenantSelectionLayout: React.FC = () => {
  const { user } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-zinc-950">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-950">
        <Link to="/businesses" className="focus:outline-none">
          <Logo subtitle="Business Hub" />
        </Link>

        <div className="flex items-center gap-2.5">
          {user?.isPlatformAdmin && (
            <Link to="/platform/dashboard">
              <Button variant="outline" size="sm" leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}>
                Platform Admin
              </Button>
            </Link>
          )}
          <ThemeToggle />
          <UserMenu context="selection" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
};
