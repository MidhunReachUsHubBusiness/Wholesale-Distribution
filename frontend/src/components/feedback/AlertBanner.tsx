import * as React from 'react';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import { cn } from '@/utils/cn';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AlertBannerProps {
  variant?: AlertVariant;
  title?: string;
  message: string;
  action?: React.ReactNode;
  className?: string;
}

const variantClasses: Record<AlertVariant, string> = {
  info: 'border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/30 dark:text-sky-200',
  success:
    'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200',
  warning:
    'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200',
  danger:
    'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/30 dark:text-rose-200',
};

const iconMap: Record<AlertVariant, React.ReactNode> = {
  info: <Info className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />,
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />,
  warning: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
  danger: <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />,
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = 'info',
  title,
  message,
  action,
  className,
}) => {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col gap-2 rounded-xl border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between',
        variantClasses[variant],
        className,
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5">{iconMap[variant]}</span>
        <div>
          {title && <p className="font-semibold">{title}</p>}
          <p className={cn(title && 'mt-0.5 opacity-90')}>{message}</p>
        </div>
      </div>
      {action && <div className="shrink-0 pl-6 sm:pl-0">{action}</div>}
    </div>
  );
};
