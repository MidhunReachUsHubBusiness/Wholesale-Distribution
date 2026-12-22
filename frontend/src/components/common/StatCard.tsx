import * as React from 'react';
import { cn } from '@/utils/cn';

export interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  className?: string;
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, hint, icon, className }) => {
  return (
    <div
      className={cn(
        'rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            {value}
          </p>
        </div>
        {icon && (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-zinc-800/70 dark:text-zinc-300">
            {icon}
          </div>
        )}
      </div>
      {hint && <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400">{hint}</p>}
    </div>
  );
};
