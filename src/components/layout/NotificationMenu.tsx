import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCircle2 } from 'lucide-react';
import { useAppDispatch } from '@/app/store/hooks';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { markNotificationReadThunk } from '@/features/tenants/slice/tenantSlice';
import { formatDateTime } from '@/utils/format';
import { cn } from '@/utils/cn';

export const NotificationMenu: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, notifications } = useTenant();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  React.useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleOpenNotification = (id: string, actionUrl?: string) => {
    if (activeTenantId) {
      void dispatch(markNotificationReadThunk({ tenantId: activeTenantId, notificationId: id }));
    }
    setOpen(false);
    if (actionUrl) {
      navigate(actionUrl);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Notifications"
        className={cn(
          'relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 cursor-pointer',
          'dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
        )}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-zinc-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
              Notifications
            </span>
            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
              {unreadCount} unread
            </span>
          </div>

          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-zinc-800">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                <CheckCircle2 className="mx-auto mb-1.5 h-5 w-5 opacity-40" />
                No notifications for this workspace.
              </div>
            ) : (
              notifications.map((notif) => (
                <button
                  key={notif.id}
                  type="button"
                  onClick={() => handleOpenNotification(notif.id, notif.actionUrl)}
                  className={cn(
                    'flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-zinc-800/60 cursor-pointer',
                    !notif.read && 'bg-indigo-50/30 dark:bg-indigo-950/15',
                  )}
                >
                  <span
                    className={cn(
                      'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                      notif.read ? 'bg-slate-300 dark:bg-zinc-700' : 'bg-indigo-600 dark:bg-indigo-400',
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                      {notif.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                      {notif.description}
                    </p>
                    <p className="mt-1 text-[10px] text-slate-400 dark:text-zinc-500">
                      {formatDateTime(notif.createdAt)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
