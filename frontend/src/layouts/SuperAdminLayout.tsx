import * as React from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Building2, Menu, ShieldAlert, X } from 'lucide-react';
import { Breadcrumbs, type BreadcrumbItem } from '@/components/common/Breadcrumbs';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { UserMenu } from '@/components/layout/UserMenu';
import { Badge } from '@/components/ui/Badge';
import { ROUTE_BREADCRUMBS, SUPER_ADMIN_NAV_GROUPS } from '@/config/navigation';
import { cn } from '@/utils/cn';

export const SuperAdminLayout: React.FC = () => {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const breadcrumbs = React.useMemo<BreadcrumbItem[]>(() => {
    const items: BreadcrumbItem[] = [{ label: 'Platform Admin', href: '/platform/dashboard' }];
    if (location.pathname.startsWith('/platform/businesses/')) {
      items.push({ label: 'Businesses', href: '/platform/businesses' });
      items.push({ label: 'Business Details' });
      return items;
    }
    const meta = ROUTE_BREADCRUMBS[location.pathname];
    if (meta && meta.label !== 'Platform Dashboard') {
      items.push({ label: meta.label });
    } else {
      items.push({ label: 'Dashboard' });
    }
    return items;
  }, [location.pathname]);

  const renderSidebar = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-zinc-800">
        <Link to="/platform/dashboard">
          <Logo subtitle="Platform Console" />
        </Link>
        <Badge variant="accent">SaaS</Badge>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Super admin navigation">
        {SUPER_ADMIN_NAV_GROUPS.map((group) => (
          <div key={group.id}>
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-slate-400 dark:text-zinc-500">
              {group.title}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const extraMatched =
                  item.matchPaths?.some((p) => location.pathname.startsWith(p)) ?? false;

                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors',
                          isActive || extraMatched
                            ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100',
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200 p-3 dark:border-zinc-800">
        <Link
          to="/businesses"
          className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <Building2 className="h-3.5 w-3.5" />
          <span>Business Directory Hub</span>
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-zinc-950">
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:sticky lg:top-0 lg:h-screen lg:shrink-0 border-r border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        {renderSidebar()}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close admin sidebar"
              className="absolute right-3 top-3.5 rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebar()}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden dark:border-zinc-800 dark:text-zinc-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-zinc-300">
              <ShieldAlert className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>SaaS Platform Owner Administration</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <UserMenu context="admin" />
          </div>
        </header>

        <div className="border-b border-slate-200/70 bg-white/60 px-4 py-2 sm:px-6 dark:border-zinc-800/80 dark:bg-zinc-900/40">
          <Breadcrumbs items={breadcrumbs} />
        </div>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
