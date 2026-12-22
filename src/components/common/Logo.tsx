import * as React from 'react';
import { Layers } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface LogoProps {
  compact?: boolean;
  subtitle?: string;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({ compact = false, subtitle, className }) => {
  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
        <Layers className="h-4.5 w-4.5" />
      </div>
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Vantix OS
          </span>
          <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            {subtitle ?? 'Wholesale Suite'}
          </span>
        </div>
      )}
    </div>
  );
};
