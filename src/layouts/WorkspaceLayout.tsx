import * as React from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Menu, PanelLeftClose, PanelLeftOpen, ShieldAlert, X } from 'lucide-react';
import { Breadcrumbs, type BreadcrumbItem } from '@/components/common/Breadcrumbs';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { BusinessSwitcher } from '@/components/layout/BusinessSwitcher';
import { NotificationMenu } from '@/components/layout/NotificationMenu';
import { UserMenu } from '@/components/layout/UserMenu';
import { ROUTE_BREADCRUMBS, WORKSPACE_NAV_GROUPS } from '@/config/navigation';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { cn } from '@/utils/cn';

export const WorkspaceLayout: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const { activeMembership } = useTenant();
  const { canAny } = usePermission();

  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const visibleGroups = React.useMemo(() => {
    return WORKSPACE_NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
        return canAny(item.requiredPermissions);
      }),
    })).filter((group) => group.items.length > 0);
  }, [canAny]);

  const breadcrumbs = React.useMemo<BreadcrumbItem[]>(() => {
    const items: BreadcrumbItem[] = [
      { label: activeMembership?.tenantName ?? 'Workspace', href: '/app/dashboard' },
    ];
    const meta = ROUTE_BREADCRUMBS[location.pathname];
    if (meta) {
      if (meta.group && meta.label !== 'Dashboard') {
        items.push({ label: meta.group });
      }
      items.push({ label: meta.label });
    }
    return items;
  }, [activeMembership?.tenantName, location.pathname]);

  const renderNavContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          'flex h-14 items-center border-b border-slate-200 px-3.5 dark:border-zinc-800',
          isCollapsed ? 'justify-center' : 'justify-between',
        )}
      >
        <Link to="/app/dashboard" className="min-w-0">
          <Logo compact={isCollapsed} subtitle="Wholesale ERP" />
        </Link>
        {!isCollapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse sidebar"
            className="hidden lg:inline-flex rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300 cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4" aria-label="Workspace navigation">
        {visibleGroups.map((group) => (
          <div key={group.id}>
            {!isCollapsed && (
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-slate-400 dark:text-zinc-500">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const extraMatched =
                  item.matchPaths?.some((prefix) => location.pathname.startsWith(prefix)) ?? false;

                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      title={isCollapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors',
                          isCollapsed && 'justify-center px-2',
                          isActive || extraMatched
                            ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100',
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {!isCollapsed && (
        <div className="border-t border-slate-200 p-3 dark:border-zinc-800">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
            <p className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">
              Phase 1 Foundation
            </p>
            <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-zinc-500">
              ERP modules (Sales, Inventory, Finance, Logistics) plug into this registry in Phase 2.
            </p>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-zinc-950">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen lg:shrink-0 border-r border-slate-200 bg-white transition-all duration-200 dark:border-zinc-800 dark:bg-zinc-900',
          collapsed ? 'lg:w-16' : 'lg:w-64',
        )}
      >
        {renderNavContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-3.5 rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
            {renderNavContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Menu className="h-4 w-4" />
            </button>

            {collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Expand sidebar"
                className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}

            <BusinessSwitcher />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user?.isPlatformAdmin && (
              <Link
                to="/admin/dashboard"
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/40 dark:text-indigo-300"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Platform Admin</span>
              </Link>
            )}
            <ThemeToggle />
            <NotificationMenu />
            <UserMenu context="workspace" />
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
