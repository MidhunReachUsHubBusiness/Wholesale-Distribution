import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, LogOut, ShieldAlert, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/store/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { logoutUser } from '@/features/auth/slice/authSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export interface UserMenuProps {
  context?: 'workspace' | 'admin' | 'selection';
}

export const UserMenu: React.FC<UserMenuProps> = ({ context = 'workspace' }) => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeMembership } = useTenant();

  if (!user) return null;

  const handleLogout = async () => {
    await dispatch(logoutUser());
    toast.success('Signed out safely');
    navigate('/login');
  };

  const items: DropdownItem[] = [];

  if (context === 'workspace') {
    items.push({
      id: 'account-settings',
      label: 'Account Settings',
      icon: <UserCog className="h-3.5 w-3.5" />,
      onClick: () => navigate('/app/settings/account'),
    });
    items.push({
      id: 'switch-business',
      label: 'Switch Business',
      icon: <Building2 className="h-3.5 w-3.5" />,
      onClick: () => navigate('/businesses'),
    });
  } else if (context === 'admin') {
    items.push({
      id: 'businesses-home',
      label: 'Business Workspaces',
      icon: <Building2 className="h-3.5 w-3.5" />,
      onClick: () => navigate('/businesses'),
    });
  }

  if (user.isPlatformAdmin && context !== 'admin') {
    items.push({
      id: 'platform-admin',
      label: 'Platform Admin Console',
      icon: <ShieldAlert className="h-3.5 w-3.5" />,
      onClick: () => navigate('/platform/dashboard'),
    });
  }

  items.push({
    id: 'logout',
    label: 'Sign Out',
    icon: <LogOut className="h-3.5 w-3.5" />,
    danger: true,
    dividerBefore: items.length > 0,
    onClick: () => void handleLogout(),
  });

  return (
    <DropdownMenu
      align="right"
      menuClassName="w-60"
      trigger={
        <button
          type="button"
          className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-left transition-colors hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800 cursor-pointer"
        >
          <Avatar src={user.avatarUrl} name={user.fullName} size="xs" />
          <div className="hidden sm:block min-w-0 max-w-[140px]">
            <p className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
              {user.fullName}
            </p>
          </div>
        </button>
      }
    >
      <div className="px-2.5 py-2 border-b border-slate-100 dark:border-zinc-800 mb-1">
        <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
          {user.fullName}
        </p>
        <p className="truncate text-[11px] text-slate-500 dark:text-zinc-400">{user.email}</p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {user.isPlatformAdmin && <Badge variant="accent">SaaS Admin</Badge>}
          {context === 'workspace' && activeMembership && (
            <Badge variant="neutral">{activeMembership.roleName}</Badge>
          )}
        </div>
      </div>

      {items.map((item) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && (
            <div className="my-1 border-t border-slate-100 dark:border-zinc-800" />
          )}
          <button
            type="button"
            onClick={item.onClick}
            className={
              item.danger
                ? 'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer'
                : 'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer'
            }
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </DropdownMenu>
  );
};
