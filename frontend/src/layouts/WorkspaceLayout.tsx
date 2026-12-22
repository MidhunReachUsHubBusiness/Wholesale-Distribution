import * as React from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, ShieldAlert, X } from 'lucide-react';
import { Breadcrumbs, type BreadcrumbItem } from '@/components/common/Breadcrumbs';
import { Logo } from '@/components/common/Logo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { BusinessSwitcher } from '@/components/layout/BusinessSwitcher';
import { NotificationMenu } from '@/components/layout/NotificationMenu';
import { UserMenu } from '@/components/layout/UserMenu';
import {
  ROUTE_BREADCRUMBS,
  WORKSPACE_NAV_GROUPS,
  filterNavGroupsForPermissions,
  type NavItemConfig,
} from '@/config/navigation';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { cn } from '@/utils/cn';

function isNavItemActive(pathname: string, item: NavItemConfig): boolean {
  if (pathname === item.path) return true;
  if (item.children?.some((c) => pathname === c.path)) return true;
  if (item.matchPaths?.some((prefix) => pathname.startsWith(prefix))) return true;
  return false;
}

export const WorkspaceLayout: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const { activeMembership } = useTenant();
  const { canAny } = usePermission();

  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [expandedGroups, setExpandedGroups] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const visibleGroups = React.useMemo(
    () => filterNavGroupsForPermissions(WORKSPACE_NAV_GROUPS, canAny),
    [canAny],
  );

  // Auto-expand the parent item containing the active route
  React.useEffect(() => {
    const nextExpanded: Record<string, boolean> = {};
    for (const group of visibleGroups) {
      for (const item of group.items) {
        if (item.children && isNavItemActive(location.pathname, item)) {
          nextExpanded[item.id] = true;
        }
      }
    }
    setExpandedGroups((prev) => ({ ...prev, ...nextExpanded }));
  }, [location.pathname, visibleGroups]);

  const toggleExpanded = (id: string) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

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
      return items;
    }

    if (location.pathname.startsWith('/app/products/')) {
      items.push({ label: 'Products', href: '/app/products' });
      items.push({ label: location.pathname.endsWith('/edit') ? 'Edit Product' : 'Product Details' });
    } else if (location.pathname.startsWith('/app/suppliers/')) {
      items.push({ label: 'Suppliers', href: '/app/suppliers' });
      items.push({ label: location.pathname.endsWith('/edit') ? 'Edit Supplier' : 'Supplier Details' });
    } else if (location.pathname.startsWith('/app/customers/')) {
      items.push({ label: 'Customers', href: '/app/customers' });
      items.push({ label: location.pathname.endsWith('/edit') ? 'Edit Customer' : 'Customer Details' });
    } else if (location.pathname.startsWith('/app/warehouses/')) {
      items.push({ label: 'Warehouses', href: '/app/warehouses' });
      items.push({ label: location.pathname.endsWith('/edit') ? 'Edit Warehouse' : 'Warehouse Details' });
    } else if (location.pathname.startsWith('/app/purchasing/orders/')) {
      items.push({ label: 'Purchase Orders', href: '/app/purchasing/orders' });
      items.push({ label: location.pathname.endsWith('/edit') ? 'Edit Purchase Order' : 'Order Details' });
    } else if (location.pathname.startsWith('/app/sales/orders/')) {
      items.push({ label: 'Sales Orders', href: '/app/sales/orders' });
      items.push({ label: location.pathname.endsWith('/edit') ? 'Edit Sales Order' : 'Order Details' });
    } else if (location.pathname.startsWith('/app/sales/invoices/')) {
      items.push({ label: 'Sales Invoices', href: '/app/sales/invoices' });
      items.push({ label: 'Invoice Details' });
    } else if (location.pathname.startsWith('/app/returns/sales/')) {
      items.push({ label: 'Sales Returns', href: '/app/returns/sales' });
      items.push({ label: 'Return Details' });
    } else if (location.pathname.startsWith('/app/returns/purchases/')) {
      items.push({ label: 'Purchase Returns', href: '/app/returns/purchases' });
      items.push({ label: 'Return Details' });
    } else if (location.pathname.startsWith('/app/finance/journals/')) {
      items.push({ label: 'Journal Entries', href: '/app/finance/journals' });
      items.push({ label: 'Journal Details' });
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
            title="Collapse sidebar"
            className="hidden lg:inline-flex rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300 dark:focus-visible:ring-zinc-500 cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4" aria-label="Workspace navigation">
        {visibleGroups.map((group, groupIndex) => (
          <div
            key={group.id}
            className={cn(
              groupIndex > 0 &&
                (isCollapsed
                  ? 'border-t border-slate-100 pt-3 dark:border-zinc-800/70'
                  : 'border-t border-slate-100 pt-4 dark:border-zinc-800/70'),
            )}
          >
            {!isCollapsed && (
              <p className="mb-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 select-none dark:text-zinc-500">
                {group.title}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const parentActive = isNavItemActive(location.pathname, item);
                const isOpen = Boolean(expandedGroups[item.id]);

                if (hasChildren && !isCollapsed) {
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(item.id)}
                        aria-expanded={isOpen}
                        className={cn(
                          'group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:focus-visible:ring-zinc-500 cursor-pointer',
                          parentActive
                            ? 'bg-slate-100 text-slate-900 font-semibold dark:bg-zinc-800/80 dark:text-zinc-100'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100',
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={cn(
                              'h-4 w-4 shrink-0 transition-colors',
                              parentActive
                                ? 'text-slate-900 dark:text-zinc-100'
                                : 'text-slate-400 group-hover:text-slate-600 dark:text-zinc-500 dark:group-hover:text-zinc-300',
                            )}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
                        )}
                      </button>

                      {isOpen && item.children && (
                        <ul className="mt-1 ml-3.5 space-y-0.5 border-l border-slate-200/90 pl-2.5 dark:border-zinc-800">
                          {item.children.map((child) => (
                            <li key={child.id}>
                              <NavLink
                                to={child.path}
                                end
                                className={({ isActive }) =>
                                  cn(
                                    'block rounded-md px-2.5 py-1.5 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:focus-visible:ring-zinc-500',
                                    isActive
                                      ? 'bg-slate-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900'
                                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100',
                                  )
                                }
                              >
                                {child.label}
                              </NavLink>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                }

                const useExactMatch = !item.matchPaths || item.matchPaths.length === 0;

                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      end={useExactMatch}
                      aria-label={isCollapsed ? item.label : undefined}
                      title={isCollapsed ? item.label : undefined}
                      className={({ isActive }) => {
                        const active = isActive || parentActive;
                        return cn(
                          'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:focus-visible:ring-zinc-500',
                          isCollapsed && 'justify-center px-2',
                          active
                            ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100',
                        );
                      }}
                    >
                      {({ isActive }) => {
                        const active = isActive || parentActive;
                        return (
                          <>
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0 transition-colors',
                                active
                                  ? 'text-white dark:text-zinc-900'
                                  : 'text-slate-400 group-hover:text-slate-600 dark:text-zinc-500 dark:group-hover:text-zinc-300',
                              )}
                            />
                            {!isCollapsed && <span className="truncate">{item.label}</span>}
                          </>
                        );
                      }}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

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
                to="/platform/dashboard"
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
