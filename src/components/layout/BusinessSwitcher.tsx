import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Check, ChevronsUpDown, Grid, Plus, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/store/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { fetchTenantContext, switchTenantContext } from '@/features/tenants/slice/tenantSlice';
import { cn } from '@/utils/cn';

export const BusinessSwitcher: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { memberships, activeTenantId, activeMembership } = useTenant();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handleSelectBusiness = async (tenantId: string, tenantName: string) => {
    setOpen(false);
    if (tenantId === activeTenantId) return;
    dispatch(switchTenantContext(tenantId));
    await dispatch(fetchTenantContext(tenantId));
    toast.success(`Switched workspace to ${tenantName}`);
    navigate('/app/dashboard');
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          'flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50 cursor-pointer',
          'dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/80',
          'max-w-[230px] sm:max-w-[280px]',
        )}
      >
        <Avatar
          src={activeMembership?.tenantLogoUrl}
          name={activeMembership?.tenantName ?? 'Workspace'}
          size="xs"
          rounded="lg"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {activeMembership?.tenantName ?? 'Select Business'}
          </p>
          <p className="truncate text-[10px] text-slate-500 dark:text-zinc-400">
            {activeMembership?.roleName ?? 'No active role'}
          </p>
        </div>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500" />
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
            Your Businesses ({memberships.length})
          </div>

          <div className="max-h-60 space-y-0.5 overflow-y-auto">
            {memberships.map((m) => {
              const isSelected = m.tenantId === activeTenantId;
              return (
                <button
                  key={m.tenantId}
                  type="button"
                  onClick={() => void handleSelectBusiness(m.tenantId, m.tenantName)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                    isSelected
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-zinc-800/70',
                  )}
                >
                  <Avatar src={m.tenantLogoUrl} name={m.tenantName} size="sm" rounded="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                        {m.tenantName}
                      </p>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <Badge variant={m.isOwner ? 'accent' : 'neutral'} className="px-1.5 py-0 text-[10px]">
                        {m.roleName}
                      </Badge>
                      <span className="truncate text-[10px] text-slate-400 dark:text-zinc-500">
                        {m.tenantCategory}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}

            {memberships.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-zinc-400">
                <Building2 className="mx-auto mb-1.5 h-5 w-5 opacity-50" />
                No businesses linked yet.
              </div>
            )}
          </div>

          <div className="my-1.5 border-t border-slate-100 dark:border-zinc-800" />

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/businesses');
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Grid className="h-3.5 w-3.5 text-slate-400" />
              <span>All Businesses</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/businesses/new');
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-slate-400" />
              <span>Create New Business</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/businesses/join');
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5 text-slate-400" />
              <span>Join Existing Business</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
