import * as React from 'react';
import { Shield, Users, Building2, MailWarning } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';

export interface DemoAccountPreset {
  label: string;
  roleHint: string;
  email: string;
  password: string;
  badge: string;
  icon: React.ReactNode;
}

const PRESETS: DemoAccountPreset[] = [
  {
    label: 'Aarav Mehta',
    roleHint: 'Multi-business (Owner + Manager)',
    email: 'aarav@apexwholesale.in',
    password: 'Password@123',
    badge: 'Multi-Tenant',
    icon: <Building2 className="h-3.5 w-3.5" />,
  },
  {
    label: 'Rohan Kapoor',
    roleHint: 'Sales Executive (Restricted RBAC)',
    email: 'rohan@apexwholesale.in',
    password: 'Password@123',
    badge: 'Limited Role',
    icon: <Users className="h-3.5 w-3.5" />,
  },
  {
    label: 'Elena Vance',
    roleHint: 'SaaS Platform Owner (/platform)',
    email: 'admin@vantix.io',
    password: 'Admin@123',
    badge: 'Super Admin',
    icon: <Shield className="h-3.5 w-3.5" />,
  },
  {
    label: 'Priya Nair',
    roleHint: 'Unverified Email Flow',
    email: 'priya@newdistro.com',
    password: 'Password@123',
    badge: 'Unverified',
    icon: <MailWarning className="h-3.5 w-3.5" />,
  },
];

export const DemoCredentialsPanel: React.FC<{
  onSelect: (email: string, password: string) => void;
}> = ({ onSelect }) => {
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
          Phase 1 Mock Accounts
        </p>
        <span className="text-[10px] text-slate-400 dark:text-zinc-500">Click to autofill</span>
      </div>
      <div className="mt-2.5 grid grid-cols-1 gap-1.5">
        {PRESETS.map((preset) => (
          <button
            key={preset.email}
            type="button"
            onClick={() => onSelect(preset.email, preset.password)}
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/20 cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-slate-400 dark:text-zinc-500 shrink-0">{preset.icon}</span>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-800 dark:text-zinc-200">
                  {preset.label}{' '}
                  <span className="font-normal text-slate-400 dark:text-zinc-500">
                    &middot; {preset.email}
                  </span>
                </p>
                <p className="truncate text-[10px] text-slate-500 dark:text-zinc-400">
                  {preset.roleHint}
                </p>
              </div>
            </div>
            <Badge variant="neutral" className="shrink-0 text-[10px]">
              {preset.badge}
            </Badge>
          </button>
        ))}
      </div>
    </div>
  );
};
